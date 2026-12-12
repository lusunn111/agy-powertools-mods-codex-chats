import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIndex, chatPage, listSidebar } from '../lib/sidebar.mjs';

const sections = [
  { id: 's1', name: 'Notes' },
  { id: 's2', name: 'Research' },
];
const catalog = [
  { id: 'p1', name: 'Atlas', roots: [{ path: '/example/folder' }], metadata: { private: 'omit' } },
  { id: 'p2', name: 'Empty project' },
  { id: 'stale', name: 'Hidden project' },
];
const current = {
  sections: [
    { id: 'notes', hostSectionIds: { local: 's1' }, itemKeys: ['codex:thread:local:one'] },
    {
      id: 'research',
      hostSectionIds: { local: 's2' },
      itemKeys: ['codex:project:legacy', 'codex:project:unknown', 'chatgpt:project:p2'],
    },
    { id: 'unrelated', name: 'Other account', itemKeys: ['codex:project:p2'] },
  ],
  sectionOrder: ['custom:research', 'custom:notes'],
};
const prefs = {
  aliases: { legacy: 'p1' },
  projectOrder: ['p2', 'legacy'],
  assignments: Object.fromEntries(
    ['two', 'foreign', 'loose'].map((id) => [id, { projectKind: 'local', projectId: 'legacy' }]),
  ),
  hosts: { two: 'local', foreign: 'other-host' },
  unassigned: ['loose'],
  layouts: { current, irrelevant: { sections: [{ id: 'missing' }] } },
};
const index = buildIndex(sections, catalog, prefs);

test('Desktop layout joins local IDs and respects the current section order without exposing roots', () => {
  assert.deepEqual(
    index.data.sections.map((s) => s.name),
    ['Research', 'Notes'],
  );
  assert.equal(index.data.sidebarSource, 'desktop');
  assert.deepEqual(index.data.projects, [
    { id: 'legacy', name: 'Atlas', sectionId: 's2' },
    { id: 'p2', name: 'Empty project', sectionId: null },
  ]);
  assert.doesNotMatch(
    JSON.stringify(listSidebar(index)),
    /example|metadata|Hidden project|Other account|unknown/,
  );
  assert.equal(index.describe({ id: 'one' }).section, 'Notes');
  assert.equal(index.describe({ id: 'two' }).project, 'Atlas');
  assert.equal(index.describe({ id: 'two' }).section, 'Research');
  assert.equal(index.describe({ id: 'foreign' }).projectId, null);
  assert.equal(index.describe({ id: 'loose', cwd: '/example/folder' }).projectId, null);
  assert.equal(index.describe({ projectId: 'p1' }).sectionId, 's2');
  assert.equal(index.matches({ id: 'two' }, { sectionId: 's1', projectId: 'legacy' }), false);
  assert.equal(index.matches({ id: 'two' }, { sectionId: 's2', projectId: 'legacy' }), true);
  assert.equal(index.matches({ id: 'two' }, { projectId: 'p1' }), true);
  assert.equal(index.matches({ id: 'three' }, { projectId: 'bogus' }), false);
});
test('Missing preferences or an ambiguous layout leave direct Codex sections usable', () => {
  const fallback = buildIndex(sections, []);
  assert.equal(fallback.data.sidebarSource, 'codex');
  assert.ok(fallback.matches({ section: { id: 's1' } }, { sectionId: 's1' }));
  assert.equal(fallback.data.projects.length, 0);
  const mixed = buildIndex(sections, catalog, { ...prefs, layouts: { a: current, b: current } });
  assert.equal(mixed.data.sidebarSource, 'codex');
  assert.equal(mixed.describe({ id: 'two' }).sectionId, null);
});
test('Section scope includes direct chats and project members beyond the first page', async () => {
  const rows = Array.from({ length: 280 }, (_, i) => ({
    id: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'),
    projectId: i >= 100 && i % 3 === 0 ? 'p1' : null,
    section: i === 2 ? { id: 's2' } : null,
    ephemeral: i === 111,
  }));
  const client = {
    async request(method, a) {
      assert.equal(method, 'thread/list');
      assert.equal(a.currentAccountOnly, true);
      assert.equal(a.archived, false);
      assert.equal(a.useStateDbOnly, true);
      assert.equal(a.searchTerm, 'demo');
      const start = Number(a.cursor || 0),
        end = start + a.limit;
      return { data: rows.slice(start, end), nextCursor: end < rows.length ? String(end) : null };
    },
  };
  const got = [];
  let cursor;
  do {
    const page = await chatPage(
      client,
      index,
      { query: 'demo', sectionId: 's2', cursor },
      { currentAccountOnly: true, archived: false },
    );
    assert.ok(page.data.length <= 24);
    got.push(...page.data);
    cursor = page.nextCursor;
    assert.ok(got.length < 100);
  } while (cursor);
  assert.deepEqual(
    got,
    rows.filter((t) => !t.ephemeral && (t.projectId || t.section)),
  );
  const empty = await chatPage(
    client,
    index,
    { query: 'demo', projectId: 'p2' },
    { currentAccountOnly: true, archived: false },
  );
  assert.deepEqual(empty.data, []);
});
