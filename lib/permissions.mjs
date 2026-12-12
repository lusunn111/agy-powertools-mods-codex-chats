// User-owned settings live outside the installation and the repository.
// No tool input, project file or chat content can set the policy path.
import { constants } from 'node:fs';
import { lstat, mkdir, open, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail, uuid } from './contract.mjs';
import { readPreferences } from './sidebar.mjs';

const directory = join(
  homedir(),
  '.gemini',
  'antigravity',
  'plugin_data',
  'agy-powertools-mods-codex-chats',
);
const filename = join(directory, 'permissions.json');
const modes = ['strict', 'collaborative', 'trusted'];
const standard = () => ({ version: 1, defaultMode: 'strict', projects: {}, threads: {} });
const projectKey = /^(?:[a-z0-9][a-z0-9_-]{0,127})$/i;
const validMap = (obj, pattern) =>
  obj &&
  Object.getPrototypeOf(obj) === Object.prototype &&
  Object.entries(obj).every(
    ([id, mode]) => pattern.test(id) && !Object.hasOwn(Object.prototype, id) && modes.includes(mode),
  );
function valid(p) {
  return (
    p?.version === 1 &&
    modes.includes(p.defaultMode) &&
    validMap(p.projects, projectKey) &&
    validMap(p.threads, uuid) &&
    Object.keys(p).every((k) => ['version', 'defaultMode', 'projects', 'threads'].includes(k))
  );
}
async function secureDirectory() {
  const s = await lstat(directory);
  return s.isDirectory() && s.uid === process.getuid() && !(s.mode & 0o022);
}

export async function readPolicy() {
  try {
    if (!(await secureDirectory())) return standard();
    const file = await open(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const s = await file.stat();
      if (!s.isFile() || s.uid !== process.getuid() || s.mode & 0o077 || s.size > 262144)
        return standard();
      const p = JSON.parse(await file.readFile('utf8'));
      return valid(p) ? p : standard();
    } finally {
      await file.close();
    }
  } catch {
    return standard();
  }
}

export function withChange(p, { mode, threadId, projectId }) {
  if (!valid(p) || (!modes.includes(mode) && mode !== 'inherit') || (threadId && projectId))
    fail('Invalid permission. 权限设置无效。');
  const next = structuredClone(p);
  const id = threadId || projectId;
  if (!id) next.defaultMode = mode;
  else {
    const map = threadId ? next.threads : next.projects;
    if (!(threadId ? uuid : projectKey).test(id) || Object.hasOwn(Object.prototype, id))
      fail('Invalid scope. 请选择有效范围。');
    if (mode === 'inherit') delete map[id];
    else map[id] = mode;
  }
  if (!valid(next)) fail('Invalid permission. 权限设置无效。');
  return next;
}

export async function savePolicy(p, expected, signal) {
  if (!valid(p)) fail('Invalid permission. 权限设置无效。');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (!(await secureDirectory())) fail('Check the plugin data directory. 请检查插件数据目录权限。');
  const json = JSON.stringify(p, null, 2) + '\n';
  if (Buffer.byteLength(json) > 262144) fail('Too many overrides. 单独设置的条目过多。');
  const tmp = join(directory, '.permissions-' + randomUUID() + '.tmp');
  const handle = await open(tmp, 'wx', 0o600);
  try {
    try {
      await handle.writeFile(json);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (expected && JSON.stringify(await readPolicy()) !== JSON.stringify(expected))
      fail('Settings changed. 请刷新权限后重试。');
    signal?.throwIfAborted();
    await rename(tmp, filename);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}

export function effective(p, t, prefs = {}) {
  if (!t?.id) return p.defaultMode;
  if (Object.hasOwn(p.threads, t.id)) return p.threads[t.id];
  if (!Object.keys(p.projects).length) return p.defaultMode;
  // Match the exact IDs used by the project's sidebar. Never grant by path or title.
  const assignment = prefs.assignments?.[t.id];
  const legacy =
    assignment?.projectKind === 'local' &&
    (!prefs.hosts?.[t.id] || prefs.hosts[t.id] === 'local') &&
    !prefs.unassigned?.includes(t.id)
      ? assignment.projectId
      : null;
  const server = t.projectId;
  const project = server
    ? Object.keys(prefs.aliases || {}).find((k) => prefs.aliases[k] === server) || server
    : legacy;
  if (project && Object.hasOwn(p.projects, project)) return p.projects[project];
  if (server && Object.hasOwn(p.projects, server)) return p.projects[server];
  // A missing desktop mapping must never bypass a more restrictive project.
  if (!prefs.assignments && Object.values(p.projects).some((m) => m !== 'trusted')) return 'strict';
  return p.defaultMode;
}

export function needsPrompt(mode, write) {
  return mode !== 'trusted' && (mode !== 'collaborative' || write);
}

async function modeFor(thread) {
  const policy = await readPolicy();
  const resolveProject =
    thread.id && !Object.hasOwn(policy.threads, thread.id) && Object.keys(policy.projects).length;
  return effective(policy, thread, resolveProject ? await readPreferences() : {});
}

// Return a guard to re-check grants immediately before delivery. In particular,
// turning off trust while a request is pending must stop automatic delivery.
export async function authorize(thread, message, confirm, signal) {
  if (signal?.aborted) return null;
  const write = message !== undefined;
  if (needsPrompt(await modeFor(thread), write)) {
    if (signal?.aborted || !(await confirm(thread, message, signal)) || signal?.aborted) return null;
    return async () => signal?.throwIfAborted();
  }
  return async (fresh = thread) => {
    if (needsPrompt(await modeFor(fresh), write)) fail('Permission changed. 授权已变更，请重新操作。');
    signal?.throwIfAborted();
  };
}

// Only send overrides related to the displayed rows, never the entire private file.
export function forPanel(p, projects = [], threads = []) {
  const pick = (map, list) =>
    Object.fromEntries(list.filter(({ id }) => Object.hasOwn(map, id)).map(({ id }) => [id, map[id]]));
  return {
    defaultMode: p.defaultMode,
    projects: pick(p.projects, projects),
    threads: pick(p.threads, threads),
  };
}
