import { realpath, stat } from 'node:fs/promises';
import { basename, isAbsolute } from 'node:path';
import { answer, check, clean, fail, Notice, uuid } from './contract.mjs';
import { binary, Client } from './codex.mjs';
import { openDeepLink, permit } from './mac.mjs';

const filter = { currentAccountOnly: true, archived: false };
const busy = new Map();
const cancelled = () => answer('Cancelled. 本机未确认，已取消。', { cancelled: true });
const eligible = (t) => uuid.test(t.id) && !t.ephemeral;

async function find(c, a) {
  const params = { ...filter, sortKey: 'updated_at', limit: 24 };
  if (a.query?.trim()) params.searchTerm = a.query.trim();
  if (a.sectionId) params.sectionId = a.sectionId;
  if (a.cursor) params.cursor = a.cursor;
  const [page, groups] = await Promise.all([
    c.request('thread/list', params),
    c.request('threadSection/list', { limit: 100 }).catch(() => ({ data: [] })),
  ]);
  const threads = page.data.filter(eligible);
  const items = threads.map((t) => ({
    id: t.id,
    title: clean(t.name) || 'Untitled',
    folder: clean(basename(t.cwd || '')),
    section: clean(t.section?.name),
    updatedAt: t.updatedAt,
  }));
  const sections = groups.data.map((e) => ({ id: e.id, name: clean(e.name) }));
  const text =
    items.map((e) => [e.title, e.folder, e.section, e.id].filter(Boolean).join(' · ')).join('\n') ||
    'No matches. 未找到对应的本机会话。';
  // App-only hints are separated from the model-facing search result.
  const paths = Object.fromEntries(threads.map((t) => [t.id, t.cwd]));
  return {
    ...answer(text, { items, sections, nextCursor: page.nextCursor || null }),
    _meta: { 'codex-chats/paths': paths },
  };
}
async function visible(c, threadId) {
  const page = await c.request('thread/list', { ...filter, includedThreadIds: [threadId], limit: 1 });
  const t = page.data.find((x) => x.id === threadId && eligible(x));
  if (!t) fail('No visible local thread. 当前账号中未找到该本机对话。');
  return t;
}
async function last(c, threadId, itemsView = 'notLoaded') {
  return (await c.request('thread/turns/list', { threadId, itemsView, sortDirection: 'desc', limit: 1 }))
    .data[0];
}
function reply(turn) {
  if (!turn) return answer('No reply yet. 暂无回复。');
  if (turn.status !== 'completed')
    return answer('Last turn did not complete. 最近一轮未成功完成。', { status: turn.status });
  const msg = turn.items.findLast(
    (i) => i.type === 'agentMessage' && i.phase !== 'commentary' && i.text,
  );
  if (!msg) return answer('No final text. 这一轮没有可读取的最终文字回复。');
  const chars = Array.from(msg.text);
  return answer(chars.slice(0, 4000).join('') + (chars.length > 4000 ? '\n…已截断 / truncated' : ''), {
    truncated: chars.length > 4000,
  });
}
async function directory(cwd) {
  if (!isAbsolute(cwd)) fail('Use an absolute path. 请填写绝对路径。');
  const path = await realpath(cwd).catch(() => null);
  if (!path || clean(path) !== path || !(await stat(path)).isDirectory())
    fail('Select an existing directory. 请选择已有的本机目录。');
  return path;
}
// Disk snapshots may report an unfinished turn as interrupted. Only the owning
// App Server's terminal event or process exit closes a live writer.
function keep(c, threadId, turnId) {
  const key = threadId + ':' + turnId;
  let closed = false;
  function finish() {
    if (closed) return;
    closed = true;
    if (busy.get(threadId) === turnId) busy.delete(threadId);
    c.close();
  }
  c.onDone = (observed) => {
    if (observed === key) finish();
  };
  c.p.once('exit', finish);
  if (c.completed.has(key) || c.p.exitCode !== null || c.p.signalCode !== null) finish();
}

async function start(c, id, message) {
  const r = await c.request('turn/start', {
    threadId: id,
    input: [{ type: 'text', text: message, text_elements: [] }],
  });
  if (!r.turn?.id || r.turn.status === 'failed')
    fail('Check the thread in Codex before retrying. 请先核对原对话。');
  busy.set(id, r.turn.id);
  keep(c, id, r.turn.id);
  return r.turn.id;
}

async function create(c, a, confirm, signal) {
  const cwd = await directory(a.cwd);
  const title = a.title.trim();
  if (signal?.aborted || !(await confirm({ cwd, name: title }, a.message, signal)) || signal?.aborted)
    return cancelled();
  if ((await directory(a.cwd)) !== cwd) fail('Path changed. 确认期间路径已变化。');
  await c.init();
  if (signal?.aborted) return cancelled();
  const { thread } = await c.request('thread/start', { cwd, ephemeral: false });
  if (!thread || !eligible(thread) || thread.cwd !== cwd)
    fail('Check new chat in Codex. 新对话状态不明确，请先在 Codex 中核对。');
  const threadId = thread.id;
  try {
    if (signal?.aborted) fail('Cancelled after thread creation. 已取消发送。');
    await c.request('thread/name/set', { threadId, name: title });
    if (signal?.aborted) fail('Cancelled after thread creation. 已取消发送。');
    const turnId = await start(c, threadId, a.message);
    return answer('Created. 已新建对话并提交首条消息。Keep the plugin running. 请保持插件运行。', {
      threadId,
      turnId,
      title,
      folder: basename(cwd),
      cwd,
    });
  } catch (e) {
    const reason = e instanceof Notice ? e.message : '';
    fail(
      'Check new chat before retrying. 已创建对话，请先核对，避免重复发送。 ' + threadId + ' ' + reason,
    );
  }
}

async function existing(c, a, send, confirm, signal) {
  const id = a.threadId;
  const t = await visible(c, id);
  const before = await last(c, id);
  if (before?.status === 'inProgress' || t.status?.type === 'active')
    fail('Thread active. 最近一轮仍在运行，请在 Codex 查看。');
  if (signal?.aborted || !(await confirm(t, send ? a.message : undefined, signal)) || signal?.aborted)
    return cancelled();
  const fresh = await visible(c, id);
  if (signal?.aborted) return cancelled();
  const latest = await last(c, id, send ? 'notLoaded' : 'full');
  if (
    t.cwd !== fresh.cwd ||
    t.name !== fresh.name ||
    before?.id !== latest?.id ||
    before?.status !== latest?.status ||
    fresh.status?.type === 'active' ||
    latest?.status === 'inProgress'
  )
    fail('Thread changed. 确认期间对话已变化，请刷新后核对。');
  if (signal?.aborted) return cancelled();
  if (!send) return reply(latest);
  // Only resume the selected ID. Never fork or take another writer's lock.
  const session = await c.request('thread/resume', { threadId: id, excludeTurns: true });
  if (
    session.thread?.id !== id ||
    session.thread.cwd !== t.cwd ||
    session.thread.status?.type !== 'idle'
  )
    fail('Cannot confirm idle thread. 无法确认原对话已空闲，已停止。');
  const pos = await last(c, id);
  if (before?.id !== pos?.id || pos?.status === 'inProgress')
    fail('Thread changed. 对话已有新消息，请重新选择。');
  if (signal?.aborted) return cancelled();
  const turnId = await start(c, id, a.message);
  return answer(
    'Accepted. 原对话已接收消息。Keep the plugin running. 请保持插件运行，完成后再读取回复。',
    { threadId: id, turnId },
  );
}

export async function call(p, { bin = binary, confirm = permit, open = openDeepLink, signal } = {}) {
  const a = check(p);
  const send = p.name === 'send_to_chat',
    creating = p.name === 'create_chat';
  const key = creating ? 'new' : a.threadId;
  if ((send || creating || p.name === 'last_reply') && busy.has(key))
    fail('Already processing. 本工具正在处理该对话，请勿重复发送。');
  if (send || creating) busy.set(key, 'checking');
  let c,
    retained = false;
  try {
    c = new Client(bin);
    if (!creating) await c.init();
    if (p.name === 'find_chats') return await find(c, a);
    if (p.name === 'open_chat') {
      await visible(c, a.threadId);
      if (signal?.aborted) return cancelled();
      await open('codex://threads/' + a.threadId);
      return answer('Requested opening in Codex. 已请求 Codex 打开原对话。');
    }
    const result = creating
      ? await create(c, a, confirm, signal)
      : await existing(c, a, send, confirm, signal);
    retained = Boolean(result.structuredContent.turnId);
    return result;
  } finally {
    if ((send || creating) && busy.get(key) === 'checking') busy.delete(key);
    if (!retained) c?.close();
  }
}
