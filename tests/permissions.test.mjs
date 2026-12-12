import assert from 'node:assert/strict';
import test from 'node:test';
import { chmod, mkdtemp, readFile, rm, stat, symlink, unlink, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { check, Notice } from '../lib/contract.mjs';

const base = { version: 1, defaultMode: 'strict', projects: {}, threads: {} };
const threadId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const original = process.env.HOME;
const root = await mkdtemp(join(tmpdir(), 'permissions-test-'));
process.env.HOME = root;
assert.equal(homedir(), root);
const { effective, withChange, needsPrompt, savePolicy, readPolicy, authorize, forPanel } = await import(
  '../lib/permissions.mjs'
);
test.after(async () => {
  if (original === undefined) delete process.env.HOME;
  else process.env.HOME = original;
  await rm(root, { recursive: true, force: true });
});

test('Strict, collaborative and trusted do not change the safety of the settings operation', () => {
  const table = { strict: [true, true], collaborative: [false, true], trusted: [false, false] };
  for (const [mode, expected] of Object.entries(table)) {
    assert.deepEqual([needsPrompt(mode, false), needsPrompt(mode, true)], expected);
  }
  for (const args of [
    { mode: 'unknown' },
    { mode: 'inherit' },
    { mode: 'trusted', projectId: 'paper', threadId },
    { mode: 'trusted', confirm: 'yes' },
  ]) {
    assert.throws(() => check({ name: 'set_permission', arguments: args }), Notice);
  }
  for (const name of ['send_to_chat', 'last_reply', 'create_chat']) {
    const args =
      name === 'create_chat'
        ? { title: 'sample', cwd: '/tmp', message: 'hello' }
        : name === 'last_reply'
          ? { threadId }
          : { threadId, message: 'hello' };
    assert.throws(() => check({ name, arguments: { ...args, mode: 'trusted' } }), Notice);
  }
});

test('Exact project and thread IDs override defaults even for identical names and directories', () => {
  const common = { name: 'Notes', cwd: '/example/shared' };
  const one = { ...common, id: threadId },
    two = { ...common, id: otherId };
  const prefs = {
    assignments: {
      [threadId]: { projectKind: 'local', projectId: 'first' },
      [otherId]: { projectKind: 'local', projectId: 'second' },
    },
    aliases: { first: 'native1', second: 'native2' },
  };
  const def = withChange(base, { mode: 'trusted' });
  const project = withChange(def, { mode: 'strict', projectId: 'first' });
  const thread = withChange(project, { mode: 'collaborative', threadId });
  assert.equal(effective(project, one, prefs), 'strict');
  assert.equal(effective(project, { ...one, projectId: 'native1' }, prefs), 'strict');
  assert.equal(effective(project, two, prefs), 'trusted');
  assert.equal(effective(project, one, {}), 'strict');
  assert.equal(effective(thread, one, prefs), 'collaborative');
  assert.equal(effective(thread, common, prefs), 'trusted');
  const inherited = withChange(thread, { mode: 'inherit', threadId });
  assert.deepEqual(inherited, project);
  assert.deepEqual(withChange(inherited, { mode: 'inherit', projectId: 'first' }), def);
  const view = forPanel(thread, [{ id: 'second' }], [two]);
  assert.deepEqual(view, { defaultMode: 'trusted', projects: {}, threads: {} });
});

test('Local permissions persist privately and revocation stops an in-flight grant', async () => {
  assert.deepEqual(await readPolicy(), base);
  const file = join(
    root,
    '.gemini',
    'antigravity',
    'plugin_data',
    'agy-powertools-mods-codex-chats',
    'permissions.json',
  );
  const trusted = withChange(base, { mode: 'trusted' });
  await savePolicy(trusted, base);
  assert.deepEqual(await readPolicy(), trusted);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const guard = await authorize({ id: threadId }, 'hello', () => assert.fail('unexpected prompt'));
  await guard();
  await savePolicy(base, trusted);
  await assert.rejects(guard(), Notice);
  await assert.rejects(savePolicy(trusted, trusted), Notice);
  assert.deepEqual(await readPolicy(), base);
  const before = await readFile(file);
  const signal = AbortSignal.abort();
  await assert.rejects(savePolicy(trusted, base, signal));
  assert.deepEqual(await readFile(file), before);
  await writeFile(file, 'malformed');
  assert.deepEqual(await readPolicy(), base);
  await writeFile(file, JSON.stringify({ ...trusted, version: 2 }));
  assert.deepEqual(await readPolicy(), base);
  await writeFile(file, JSON.stringify(trusted));
  await chmod(file, 0o644);
  assert.deepEqual(await readPolicy(), base);
  await unlink(file);
  const target = join(root, 'another-policy');
  await writeFile(target, JSON.stringify(trusted), { mode: 0o600 });
  await symlink(target, file);
  assert.deepEqual(await readPolicy(), base);
});
