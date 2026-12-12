// node tests/integration.mjs [--codex PATH] [--bridge PATH]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { codex: { type: 'string' }, bridge: { type: 'string' } } });
const bin = values.codex ? resolve(values.codex) : 'codex';
const bridge = values.bridge
  ? resolve(values.bridge)
  : fileURLToPath(new URL('../bridge.mjs', import.meta.url));
const worker = fileURLToPath(new URL('./exercise.mjs', import.meta.url));
const requests = [];

// A tiny streaming Responses API. No SDK, token, remote model, or websocket.
function respond(res, data) {
  const n = requests.push(data.input);
  const response = {
    id: 'resp_' + n,
    object: 'response',
    model: data.model,
    created_at: Math.floor(Date.now() / 1000),
  };
  const text = 'FIXTURE_REPLY_' + n;
  const part = { type: 'output_text', text, annotations: [] };
  const item = {
    type: 'message',
    id: 'msg_' + n,
    role: 'assistant',
    status: 'completed',
    content: [part],
  };
  const ref = { item_id: item.id, output_index: 0, content_index: 0 };
  const events = [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress', content: [] },
    },
    { type: 'response.content_part.added', ...ref, part: { ...part, text: '' } },
    { type: 'response.output_text.delta', ...ref, delta: text },
    { type: 'response.output_text.done', ...ref, text },
    { type: 'response.content_part.done', ...ref, part },
    { type: 'response.output_item.done', output_index: 0, item },
    {
      type: 'response.completed',
      response: {
        ...response,
        status: 'completed',
        output: [item],
        usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 },
      },
    },
  ];
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  res.end(
    events
      .map(
        (event, sequence_number) =>
          `event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number })}\n\n`,
      )
      .join(''),
  );
}

const server = createServer(async (req, res) => {
  if (req.method !== 'POST' || req.url !== '/v1/responses') return res.writeHead(404).end();
  if (req.headers.authorization || req.headers.cookie) return res.writeHead(403).end();
  try {
    let body = '';
    req.setEncoding('utf8');
    for await (const chunk of req) body += chunk;
    respond(res, JSON.parse(body));
  } catch {
    res.writeHead(400).end();
  }
});

function environment(root, port) {
  // Never inherit CODEX_HOME, authentication, machine-wide Git preferences,
  // NODE_OPTIONS or user model/provider overrides in the worker or its children.
  const privatePaths = [process.env.CODEX_HOME, join(homedir(), '.codex')].filter(Boolean);
  const searchPath = process.env.PATH.split(delimiter).filter(
    (path) =>
      isAbsolute(path) && !privatePaths.some((base) => path === base || path.startsWith(base + '/')),
  );
  const env = {
    PATH: searchPath.join(delimiter),
    LANG: 'en_US.UTF-8',
    USER: 'offline-test',
    SHELL: '/bin/sh',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    NO_PROXY: '127.0.0.1,localhost',
    no_proxy: '127.0.0.1,localhost',
  };
  for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy']) {
    env[key] = 'http://127.0.0.1:1';
  }
  for (const key of [
    'HOME',
    'CODEX_HOME',
    'TMPDIR',
    'XDG_CACHE_HOME',
    'XDG_CONFIG_HOME',
    'XDG_DATA_HOME',
  ]) {
    env[key] = join(root, key);
    mkdirSync(env[key], { mode: 0o700 });
  }
  writeFileSync(
    join(env.CODEX_HOME, 'config.toml'),
    `model = "gpt-5.4"
model_provider = "offline"
sandbox_mode = "read-only"
approval_policy = "never"
cli_auth_credentials_store = "file"
check_for_update_on_startup = false
web_search = "disabled"
[analytics]
enabled = false
[feedback]
enabled = false
[features]
memories = false
[model_providers.offline]
name = "Offline test"
base_url = "http://127.0.0.1:${port}/v1"
wire_api = "responses"
requires_openai_auth = false
request_max_retries = 0
stream_max_retries = 0
supports_websockets = false
`,
  );
  return env;
}

async function run(root, port) {
  const env = environment(root, port);
  const cwd = join(root, 'project');
  mkdirSync(cwd, { mode: 0o700 });
  const cmd = [process.execPath, worker, bridge, bin];
  if (process.platform === 'darwin') {
    const policy = `(version 1)(allow default)
      (deny network*)(allow network-outbound (remote tcp "localhost:${port}"))
      (deny file-write*)(allow file-write* (subpath (param "ROOT")) (literal "/dev/null"))`;
    cmd.unshift('/usr/bin/sandbox-exec', '-D', 'ROOT=' + root, '-p', policy);
  }
  const child = spawn(cmd[0], cmd.slice(1), {
    env,
    cwd,
    detached: true,
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  function stop() {
    if (!child.pid) return;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch (e) {
      if (e.code !== 'ESRCH') throw e;
    }
  }
  const timeout = setTimeout(stop, 90000);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    const [status, signal] = await once(child, 'exit');
    assert.equal(status, 0, 'Test worker failed or timed out (' + (signal || status) + ')');
  } finally {
    clearTimeout(timeout);
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    stop();
  }
}

const root = realpathSync(mkdtempSync(join(tmpdir(), 'codex-chats-test-')));
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  await run(root, server.address().port);
  assert.equal(
    requests.length,
    2,
    'Only the seed turn and confirmed continuation may call the provider',
  );
  const history = requests[1]
    .filter((item) => item.type === 'message')
    .flatMap((item) => item.content.map((part) => [item.role, part.text]))
    .filter(([, text]) => text?.startsWith('FIXTURE_'));
  assert.deepEqual(history, [
    ['user', 'FIXTURE_FIRST'],
    ['assistant', 'FIXTURE_REPLY_1'],
    ['user', 'FIXTURE_SECOND'],
  ]);
  console.log('PASS  exactly two local model requests with preserved user and assistant history');
} finally {
  server.close();
  server.closeAllConnections();
  rmSync(root, { recursive: true, force: true, maxRetries: 3 });
}
