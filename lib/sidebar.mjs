// Project membership on some Codex desktop versions still lives in sidebar
// preferences. Only join their IDs to objects returned by the local App Server.
import { execFile } from 'node:child_process';
import { lstat, realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { answer, clean, fail, uuid } from './contract.mjs';

const run = promisify(execFile);
const settingsQuery = `
PRAGMA trusted_schema=OFF;
PRAGMA query_only=ON;
SELECT key, value FROM settings
 WHERE (scope='global' AND key IN
        ('project-order','app-server-project-id-by-legacy-project-id-by-host',
         'thread-project-assignments','thread-project-membership-host-ids','projectless-thread-ids'))
    OR (key IN ('sidebar-custom-sections-v3','unified-sidebar-project-order-v1')
        AND scope='electron-owner-atoms:' ||
        (SELECT json_extract(value,'$') FROM settings
          WHERE scope='global' AND key='electron-renderer-content-owner'));
`;

// On a missing or incompatible preferences store, the stable chat search stays usable.
export async function readPreferences() {
  if (process.platform !== 'darwin') return {};
  try {
    const home = await realpath(process.env.CODEX_HOME || join(homedir(), '.codex'));
    const db = join(home, '.codex-global-state.sqlite');
    if (!(await lstat(db)).isFile()) return {};
    const { stdout } = await run(
      '/usr/bin/sqlite3',
      ['-readonly', '-init', '/dev/null', '-batch', '-json', db, settingsQuery],
      { timeout: 1600, maxBuffer: 4194304, env: { HOME: home, PATH: '/usr/bin:/bin' } },
    );
    const row = Object.fromEntries(JSON.parse(stdout).map(({ key, value }) => [key, JSON.parse(value)]));
    return {
      aliases: row['app-server-project-id-by-legacy-project-id-by-host']?.['local:' + home],
      projectOrder: row['project-order'],
      assignments: row['thread-project-assignments'],
      unassigned: row['projectless-thread-ids'],
      hosts: row['thread-project-membership-host-ids'],
      layouts: row['sidebar-custom-sections-v3'],
      sidebarOrder: row['unified-sidebar-project-order-v1'],
    };
  } catch {
    return {};
  }
}

const array = (x) => (Array.isArray(x) ? x : []);
const byId = (list) => new Map(list.map((x) => [x.id, x]));
const sectionKey = (s) => s.hostSectionIds?.local || s.id;
const prefix = 'codex:project:';
const projectKey = (key) =>
  typeof key === 'string' && key.startsWith(prefix) ? key.slice(prefix.length) : '';
const threadPrefix = 'codex:thread:local:';

export function buildIndex(groups, catalog, prefs = {}) {
  const sections = groups.map((s) => ({ id: s.id, name: clean(s.name) }));
  const known = byId(sections);
  // Only accept a single matching layout. Never merge accounts or trust a
  // desktop-only section label, unknown project or unverified thread ID.
  const layouts = Object.values(prefs.layouts || {}).filter((v) =>
    array(v?.sections).some((s) => s && known.has(sectionKey(s))),
  );
  const layout = layouts.length === 1 ? layouts[0] : null;
  const orderedSections = new Set(),
    projectSections = new Map(),
    direct = new Map();
  if (layout) {
    const custom = array(layout.sections).filter((s) => s && known.has(sectionKey(s)));
    const order = array(layout.sectionOrder);
    const rows = byId(custom);
    const sequence = new Set([
      ...order.filter((v) => typeof v === 'string' && v.startsWith('custom:')).map((x) => x.slice(7)),
      ...rows.keys(),
    ]);
    for (const key of sequence) {
      const s = rows.get(key);
      if (!s) continue;
      const id = sectionKey(s);
      orderedSections.add(id);
      for (const item of array(s.itemKeys)) {
        if (projectKey(item)) projectSections.set(projectKey(item), id);
        if (typeof item === 'string' && item.startsWith(threadPrefix))
          direct.set(item.slice(threadPrefix.length), id);
      }
    }
  }
  for (const s of sections) orderedSections.add(s.id);
  const aliases = prefs.aliases || {};
  const legacyById = new Map(Object.entries(aliases).map(([old, id]) => [id, old]));
  const projectById = byId(catalog);
  const resolve = (k) => (projectById.has(k) ? k : aliases[k]);
  const active = new Set(
    array(prefs.projectOrder)
      .map(resolve)
      .filter((id) => projectById.has(id)),
  );
  const sorted = new Set(
    [
      ...projectSections.keys(),
      ...array(prefs.sidebarOrder).map(projectKey),
      ...array(prefs.projectOrder),
      ...projectById.keys(),
    ].map(resolve),
  );
  const projects = [];
  const byAnyId = new Map();
  for (const serverId of sorted) {
    const p = projectById.get(serverId);
    if (!p || (active.size && !active.has(serverId))) continue;
    const id = legacyById.get(serverId) || serverId;
    const entry = {
      id,
      name: clean(p.name) || 'Untitled',
      sectionId: projectSections.get(id) || projectSections.get(serverId) || null,
    };
    projects.push(entry);
    byAnyId.set(id, entry);
    byAnyId.set(serverId, entry);
  }
  const unassigned = new Set(array(prefs.unassigned));
  const describe = (t) => {
    const assignment = prefs.assignments?.[t.id];
    const host = prefs.hosts?.[t.id];
    // Never infer membership from cwd. Multiple projects may share a directory.
    const legacy =
      assignment?.projectKind === 'local' && (!host || host === 'local') && !unassigned.has(t.id)
        ? assignment.projectId
        : null;
    const project = byAnyId.get(t.projectId || legacy);
    const sectionId = t.section?.id || direct.get(t.id) || project?.sectionId || null;
    return {
      projectId: project?.id ?? null,
      project: project?.name ?? '',
      sectionId,
      section: known.get(sectionId)?.name || clean(t.section?.name),
    };
  };
  return {
    data: {
      sections: [...orderedSections].map((id) => known.get(id)),
      projects,
      sidebarSource: layout ? 'desktop' : 'codex',
    },
    describe,
    matches(t, a) {
      const { sectionId, projectId } = describe(t);
      if (a.projectId && byAnyId.get(a.projectId)?.id !== projectId) return false;
      return (
        !a.sectionId || sectionId === a.sectionId || byAnyId.get(projectId)?.sectionId === a.sectionId
      );
    },
  };
}

async function allPages(c, method, params = {}) {
  const items = [],
    seen = new Set();
  let cursor;
  do {
    const page = await c.request(method, { ...params, limit: 100, ...(cursor ? { cursor } : {}) });
    items.push(...page.data);
    cursor = page.nextCursor;
    if (cursor && (seen.has(cursor) || seen.size >= 50)) break;
    seen.add(cursor);
  } while (cursor);
  return items;
}

export async function sidebar(c) {
  const [groups, catalog, prefs] = await Promise.all([
    allPages(c, 'threadSection/list').catch(() => []),
    allPages(c, 'project/list', { sortKey: 'position' }).catch(() => []),
    readPreferences(),
  ]);
  try {
    return buildIndex(groups, catalog, prefs);
  } catch {
    return buildIndex(groups, catalog);
  }
}

export function listSidebar(index) {
  const { data } = index;
  const lines = [];
  for (const section of [...data.sections, { id: null, name: 'Other projects / 其他项目' }]) {
    const items = data.projects.filter((p) => p.sectionId === section.id);
    if (!section.id && !items.length) continue;
    lines.push([section.name, section.id].filter(Boolean).join(' · '));
    for (const p of items) lines.push('  ' + p.name + ' · ' + p.id);
  }
  return answer(lines.join('\n') || 'No local projects or sections. 暂无可用的本机项目或分区。', data);
}

// The server only filters directly assigned threads. For an inherited project
// section, use indexed metadata, preserving title search and account visibility.
const size = 24;
const pageToken = (cursor, skip) =>
  'p1.' + Buffer.from(JSON.stringify([cursor, skip])).toString('base64url');
function readToken(token) {
  if (!token) return [null, 0];
  try {
    if (!token.startsWith('p1.')) throw Error();
    const [cursor, skip] = JSON.parse(Buffer.from(token.slice(3), 'base64url'));
    if (
      (cursor === null || typeof cursor === 'string') &&
      Number.isInteger(skip) &&
      skip >= 0 &&
      skip < 100
    )
      return [cursor, skip];
  } catch {}
  fail('Refresh this search. 请刷新后重新查询。');
}

export async function chatPage(c, index, a, filter, signal) {
  const base = { ...filter, sortKey: 'updated_at', useStateDbOnly: true };
  if (a.query?.trim()) base.searchTerm = a.query.trim();
  if (!a.projectId && !a.sectionId) {
    const page = await c.request('thread/list', {
      ...base,
      limit: size,
      ...(a.cursor ? { cursor: a.cursor } : {}),
    });
    return {
      data: page.data.filter((t) => uuid.test(t.id) && !t.ephemeral),
      nextCursor: page.nextCursor,
    };
  }
  let [cursor, skip] = readToken(a.cursor);
  const data = [];
  for (let i = 0; i < 20; i++) {
    signal?.throwIfAborted();
    const page = await c.request('thread/list', { ...base, limit: 100, ...(cursor ? { cursor } : {}) });
    for (let j = skip; j < page.data.length; j++) {
      const t = page.data[j];
      if (!uuid.test(t.id) || t.ephemeral || !index.matches(t, a)) continue;
      if (data.length === size) return { data, nextCursor: pageToken(cursor, j) };
      data.push(t);
    }
    if (!page.nextCursor || cursor === page.nextCursor) return { data, nextCursor: null };
    cursor = page.nextCursor;
    skip = 0;
  }
  return { data, nextCursor: pageToken(cursor, 0) };
}
