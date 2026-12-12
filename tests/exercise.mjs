// Worker for integration.mjs. Never invoke a real client outside the disposable fixture.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, readFileSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [bridge, bin] = process.argv.slice(2);
const root = dirname(process.cwd());
assert.match(basename(root), /^codex-chats-test-/);
assert.equal(process.cwd(), join(root, 'project'));
assert.equal(process.env.HOME, join(root, 'HOME'));
assert.equal(process.env.CODEX_HOME, join(root, 'CODEX_HOME'));
assert.match(
  readFileSync(join(process.env.CODEX_HOME, 'config.toml'), 'utf8'),
  /^base_url = "http:\/\/127\.0\.0\.1:\d+\/v1"$/m,
);
assert.ok(bin && bridge);
const { call } = await import(pathToFileURL(bridge));

// Only write inside the disposable HOME checked above. Start without a policy
// so the cancellation and duplicate checks also exercise the public default.
const permissionFile = join(
  process.env.HOME,
  '.gemini/antigravity/plugin_data/agy-powertools-mods-codex-chats/permissions.json',
);
function setPermissions(defaultMode, threads = {}) {
  mkdirSync(dirname(permissionFile), { recursive: true, mode: 0o700 });
  writeFileSync(permissionFile, JSON.stringify({ version: 1, defaultMode, projects: {}, threads }), {
    mode: 0o600,
  });
}

// Hold a real independent writer and inspect persisted turns through public RPCs.
async function withOwner(test) {
  const child = spawn(bin, ['app-server', '--stdio'], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exited = once(child, 'close');
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity })[Symbol.asyncIterator]();
  const write = (message) => child.stdin.write(JSON.stringify(message) + '\n');
  let id = 0;
  async function rpc(method, params) {
    write({ method, params, id: ++id });
    for (;;) {
      const line = await lines.next();
      assert.ok(!line.done, 'Codex App Server exited early');
      const msg = JSON.parse(line.value);
      if (msg.method && msg.id !== undefined) {
        write({
          id: msg.id,
          error: { code: -32601, message: 'No interactive capabilities in this test' },
        });
      } else if (msg.id === id) {
        assert.ok(!msg.error, method + ' failed: ' + msg.error?.message);
        return msg.result;
      }
    }
  }
  try {
    await rpc('initialize', { clientInfo: { name: 'offline_test', version: '1' } });
    write({ method: 'initialized', params: {} });
    return await test(rpc);
  } finally {
    child.stdin.end();
    const stop = setTimeout(() => child.kill('SIGKILL'), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(stop);
    }
  }
}

async function go(name, args, options = {}) {
  const unexpected = () => assert.fail('unexpected confirmation or deep link');
  const result = await call(
    { name, arguments: args },
    { bin, confirm: unexpected, open: unexpected, ...options },
  );
  return result.structuredContent;
}

const title = 'Synthetic sidebar thread';
const create = { title, cwd: process.cwd(), message: 'FIXTURE_FIRST' };
const cancel = async () => false;
const rejected = (error) => error instanceof Error && error.name === 'Error';
await assert.rejects(go('create_chat', { ...create, cwd: 'relative' }), rejected);
assert.equal((await go('create_chat', create, { confirm: cancel })).cancelled, true);
const cancelledDuringPrompt = () => {
  const controller = new AbortController();
  return {
    signal: controller.signal,
    confirm: async (_t, _m, signal) => {
      assert.equal(signal, controller.signal);
      controller.abort();
      return true;
    },
  };
};
assert.equal((await go('create_chat', create, cancelledDuringPrompt())).cancelled, true);
const alias = join(root, 'selected-directory');
symlinkSync(create.cwd, alias, 'dir');
let swapped = false;
await assert.rejects(
  go(
    'create_chat',
    { ...create, cwd: alias },
    {
      confirm: async (thread) => {
        assert.equal(thread.cwd, create.cwd);
        unlinkSync(alias);
        symlinkSync(process.env.HOME, alias, 'dir');
        swapped = true;
        return true;
      },
    },
  ),
  rejected,
);
assert.ok(swapped);
assert.deepEqual((await go('find_chats', {})).items, []);
let checkedDuplicateCreate = false;
const cancelledCreate = await go('create_chat', create, {
  confirm: async (thread, message) => {
    assert.equal(thread.cwd, create.cwd);
    assert.equal(thread.name, title);
    assert.equal(message, create.message);
    await assert.rejects(go('create_chat', create), rejected);
    checkedDuplicateCreate = true;
    return false;
  },
});
assert.ok(checkedDuplicateCreate && cancelledCreate.cancelled);
assert.deepEqual((await go('find_chats', {})).items, []);

// go() fails with AssertionError on any unexpected confirmation or deep link.
setPermissions('trusted');
const created = await go('create_chat', create);
unlinkSync(permissionFile);
const { threadId } = created;
assert.ok(threadId && created.turnId);
assert.equal(created.title, title);
assert.equal(created.cwd, create.cwd);
assert.equal(created.folder, basename(create.cwd));
const target = { threadId };
const followup = { threadId, message: 'FIXTURE_SECOND' };
const approve = async (thread, message) => {
  assert.equal(thread.id, threadId);
  assert.equal(thread.cwd, process.cwd());
  assert.equal(thread.name, title);
  assert.equal(message, followup.message);
  return true;
};
async function expectReply(text) {
  let reads = 0;
  const confirm = async (thread, message) => {
    assert.equal(thread.id, threadId);
    assert.equal(message, undefined);
    reads++;
    return true;
  };
  const deadline = Date.now() + 15000;
  while (true) {
    try {
      const result = await go('last_reply', target, { confirm });
      if (result.text === text) break;
      if (Date.now() > deadline) assert.equal(result.text, text);
    } catch (error) {
      if (error instanceof assert.AssertionError || Date.now() > deadline) throw error;
    }
    await sleep(150);
  }
  assert.ok(reads > 0);
}
await expectReply('FIXTURE_REPLY_1');
console.log('PASS  strict creation guards and trusted creation without confirmation');
const listed = await call({ name: 'find_chats', arguments: { query: 'Synthetic' } }, { bin });
const matches = listed.structuredContent;
assert.equal(listed._meta['codex-chats/paths'][threadId], create.cwd);
assert.ok(!JSON.stringify([listed.content, matches]).includes(create.cwd));
assert.ok(!JSON.stringify(listed).includes('FIXTURE_FIRST'));
assert.ok(!JSON.stringify(listed).includes('FIXTURE_REPLY_1'));
assert.deepEqual(
  matches.items.map((t) => [t.id, t.title]),
  [[threadId, title]],
);
assert.doesNotMatch(JSON.stringify(matches), /FIXTURE_(FIRST|REPLY)/);
assert.deepEqual((await go('find_chats', { query: 'nothing-matches-this' })).items, []);
const links = [];
const otherId = '00000000-0000-4000-8000-000000000000';
await assert.rejects(go('open_chat', { threadId: otherId }), rejected);
await go('open_chat', target, { open: (url) => links.push(url) });
assert.deepEqual(links, ['codex://threads/' + threadId]);
console.log('PASS  find by title and open an exact local deep link via callback');

assert.equal((await go('send_to_chat', followup, cancelledDuringPrompt())).cancelled, true);
assert.equal((await go('last_reply', target, cancelledDuringPrompt())).cancelled, true);
const cancelledRead = await go('last_reply', target, { confirm: cancel });
assert.equal(cancelledRead.cancelled, true);
assert.doesNotMatch(JSON.stringify(cancelledRead), /FIXTURE_REPLY/);
assert.equal((await go('send_to_chat', followup, { confirm: cancel })).cancelled, true);
await assert.rejects(go('send_to_chat', { ...followup, threadId: 'invalid' }), rejected);
for (const message of [' ', 'x'.repeat(601), 'x\n'.repeat(12) + 'x', 'x\u202ey']) {
  await assert.rejects(go('send_to_chat', { threadId, message }), rejected);
}
await expectReply('FIXTURE_REPLY_1');
console.log('PASS  invalid requests and cancelled reads or sends leave the first reply intact');

await withOwner(async (rpc) => {
  const { thread } = await rpc('thread/resume', { threadId, excludeTurns: true });
  assert.equal(thread.id, threadId);
  assert.equal(thread.status.type, 'idle');
  let confirmed = false;
  await assert.rejects(
    go('send_to_chat', followup, {
      confirm: async (...args) => {
        confirmed = true;
        return approve(...args);
      },
    }),
    rejected,
  );
  assert.ok(confirmed, 'The independently held writer lock must prevent a confirmed send');
  const history = await rpc('thread/turns/list', { threadId, itemsView: 'full', sortDirection: 'asc' });
  assert.equal(history.data.length, 1);
});
console.log('PASS  second writer refused while an independent app-server owns the thread');

let renamed = false;
await assert.rejects(
  go('send_to_chat', followup, {
    confirm: async (...args) => {
      await approve(...args);
      await withOwner(async (rpc) => {
        await rpc('thread/name/set', { threadId, name: 'Changed while confirming' });
      });
      renamed = true;
      return true;
    },
  }),
  rejected,
);
assert.ok(renamed);
assert.equal((await go('find_chats', {})).items[0].title, 'Changed while confirming');
await withOwner((rpc) => rpc('thread/name/set', { threadId, name: title }));
console.log('PASS  a target renamed during confirmation cannot receive a stale send');

let checkedDuplicate = false;
const cancelledSend = await go('send_to_chat', followup, {
  confirm: async (...args) => {
    await approve(...args);
    await assert.rejects(go('send_to_chat', followup), rejected);
    checkedDuplicate = true;
    return false;
  },
});
assert.ok(checkedDuplicate && cancelledSend.cancelled);

setPermissions('collaborative');
assert.equal((await go('last_reply', target)).text, 'FIXTURE_REPLY_1');
console.log('PASS  collaborative read without confirmation');

// An override for a different ID must not make every thread prompt.
setPermissions('trusted', { [otherId]: 'strict' });
assert.equal((await go('last_reply', target)).text, 'FIXTURE_REPLY_1');
setPermissions('trusted', { [threadId]: 'strict' });
let prompted = false;
const restricted = await go('last_reply', target, {
  confirm: async (thread, message) => {
    assert.equal(thread.id, threadId);
    assert.equal(message, undefined);
    prompted = true;
    return false;
  },
});
assert.ok(prompted && restricted.cancelled);
assert.doesNotMatch(JSON.stringify(restricted), /FIXTURE_REPLY/);
setPermissions('trusted');
assert.equal((await go('last_reply', target)).text, 'FIXTURE_REPLY_1');
console.log('PASS  strict thread override blocks an otherwise trusted read until removed');

const sent = await go('send_to_chat', followup);
unlinkSync(permissionFile);
assert.ok(sent.turnId);
assert.equal(sent.threadId, threadId);
await expectReply('FIXTURE_REPLY_2');
await withOwner(async (rpc) => {
  const history = await rpc('thread/turns/list', { threadId, itemsView: 'full', sortDirection: 'asc' });
  assert.deepEqual(
    history.data.map((turn) => turn.status),
    ['completed', 'completed'],
  );
  assert.deepEqual(
    history.data.map((turn) => turn.id),
    [created.turnId, sent.turnId],
  );
});
assert.deepEqual(
  (await go('find_chats', {})).items.map((item) => item.id),
  [threadId],
);
console.log('PASS  strict duplicate rejected and one trusted continuation persisted without a prompt');
