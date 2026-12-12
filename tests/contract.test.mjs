import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { check, info, Notice } from '../lib/contract.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const rpc = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const threadId = '00000000-0000-4000-8000-000000000001';

function run(requests) {
  const cfg = JSON.parse(read('mcp_config.json')).mcpServers.local;
  assert.equal(cfg.command, 'node');
  const args = cfg.args.map((arg) => arg.replace('${PLUGIN_ROOT}', root));
  const child = spawnSync(process.execPath, args, {
    input: requests.map((r) => JSON.stringify(r) + '\n').join(''),
    cwd: root,
    encoding: 'utf8',
    timeout: 8000,
    env: { PATH: process.env.PATH },
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stderr, '');
  return Object.fromEntries(
    child.stdout
      .trim()
      .split('\n')
      .map((line) => {
        const obj = JSON.parse(line);
        assert.equal(obj.jsonrpc, '2.0');
        return [obj.id, obj];
      }),
  );
}
test('Manifest, MCP entrypoints and packaged HTML use the same version and resource', () => {
  assert.match(info.name, /^agy-powertools-mods-[a-z0-9][a-z0-9-]{0,47}$/);
  assert.ok(Buffer.byteLength(read('plugin.json')) <= 32768);
  const res = run([
    rpc(1, 'initialize', { protocolVersion: '2025-11-25' }),
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    rpc(2, 'tools/list'),
    rpc(3, 'resources/list'),
    rpc(4, 'resources/read', { uri: 'ui://codex-chats/panel.html' }),
    rpc(5, 'ping'),
  ]);
  assert.deepEqual(res[1].result.serverInfo, info);
  assert.deepEqual(res[5].result, {});
  const tools = res[2].result.tools;
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'create_chat',
    'find_chats',
    'last_reply',
    'list_sidebar',
    'open_chat',
    'send_to_chat',
    'set_permission',
  ]);
  assert.deepEqual(tools.find((t) => t.name === 'set_permission')._meta.ui.visibility, ['app']);
  assert.ok(tools.every((t) => t.inputSchema.additionalProperties === false));
  const search = tools.find((t) => t.name === 'find_chats');
  assert.deepEqual(search.inputSchema.required, []);
  assert.deepEqual(
    search._meta['com.google.antigravity/ui'].entrypoints.map((e) => e.type),
    ['aux_pane', 'global'],
  );
  const app = res[4].result.contents[0];
  assert.equal(search._meta.ui.resourceUri, app.uri);
  assert.equal(res[3].result.resources[0].uri, app.uri);
  assert.equal(app.mimeType, 'text/html;profile=mcp-app');
  assert.equal(app.text, read('panel.html'));
  assert.ok(app.text.includes(info.version));
  assert.match(app.text, /data-agy-ext-root/);
  assert.doesNotMatch(app.text, /\.innerHTML|\.outerHTML|insertAdjacentHTML|\beval\(/);
  assert.deepEqual(app._meta.ui.csp, { connectDomains: [], resourceDomains: [] });
});
test('Invalid tool calls and arbitrary file reads fail without a Codex process', () => {
  const res = run([
    rpc(1, 'tools/call', { name: 'send_to_chat', arguments: { threadId, message: ' ', extra: true } }),
    rpc(2, 'resources/read', { uri: 'file:///tmp/example' }),
    rpc(3, 'unknown'),
    rpc(4, 'tools/call', { name: 'unknown' }),
  ]);
  assert.equal(res[1].result.isError, true);
  assert.equal(res[2].error.code, -32602);
  assert.equal(res[3].error.code, -32601);
  assert.equal(res[4].result.isError, true);
});
test('Validate IDs, message size, controls and unknown fields before any action', () => {
  const send = (args) =>
    check({ name: 'send_to_chat', arguments: { threadId, message: 'OK', ...args } });
  assert.equal(send({ message: 'a'.repeat(600) }).threadId, threadId);
  for (const args of [
    { threadId: '' },
    { threadId: 'other' },
    { threadId: threadId + '/x' },
    { message: 'x\u202ey' },
    { message: '\t' },
    { message: 'a'.repeat(601) },
    { message: 'a\n'.repeat(12) + 'a' },
    { confirm: true },
    { constructor: 'test' },
  ]) {
    assert.throws(() => send(args), Notice);
  }
  assert.deepEqual(check({ name: 'find_chats' }), {});
});
