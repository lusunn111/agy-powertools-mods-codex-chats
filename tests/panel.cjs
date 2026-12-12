const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

const html = fs.readFileSync(process.argv[2] || path.join(__dirname, '..', 'panel.html'), 'utf8');
const hostMarkup = `<!doctype html><meta charset="utf-8">
<style>
*{box-sizing:border-box} body{background:#f3f5f7;color:#192628;margin:0;padding:20px;font:14px -apple-system,'PingFang SC',sans-serif}
main{display:flex;gap:18px}iframe{display:block;width:360px;height:582px;border-radius:15px;border:1px solid #e1e4e6;background:white;box-shadow:0 2px 8px #26383108}
h2{font-size:15px;margin:0 0 11px 2px;font-weight:600}footer{font-size:12px;color:#656e73;text-align:center;margin:16px auto 0}
</style>
<main><section><h2></h2><iframe></iframe></section><section><h2></h2><iframe></iframe></section><section><h2></h2><iframe></iframe></section></main>
<footer></footer>`;
function host({ html, locale, theme, fallback }) {
  const zh = locale === 'zh-CN';
  const titles = zh
    ? ['01　按分区和项目浏览', '02　续聊或读取回复', '03　同目录新建对话']
    : ['01　Browse sections and projects', '02　Read or continue', '03　Start a separate chat'];
  document.querySelectorAll('h2').forEach((el, i) => {
    el.textContent = titles[i];
  });
  document.querySelector('footer').textContent = zh
    ? 'Codex Chats　·　Antigravity 面板示例　·　模拟数据'
    : 'Codex Chats　·　Antigravity panel preview　·　Sample data';
  const names = zh
    ? ['周报整理', '地图渲染优化', '轨迹回放测试', '文献检索', '图例与配色']
    : ['Weekly notes', 'Map rendering', 'Route playback', 'Literature search', 'Chart palette'];
  const research = zh ? '研究' : 'Research',
    design = zh ? '设计' : 'Design';
  const items = names.map((title, i) => ({
    id: 'demo-5bda9f1' + i,
    title,
    section: i === 4 ? design : research,
    sectionId: i === 4 ? 'studio' : 'lab',
    projectId: [null, 'map', 'map', 'books', 'color'][i],
    project: ['', 'Atlas', 'Atlas', zh ? '文献库' : 'Reading list', 'Studio'][i],
    folder: ['Notes', 'Atlas', 'Atlas', 'Library', 'Studio'][i],
    updatedAt: new Date().setHours(14 - i, 30 + i, 0, 0) / 1000,
  }));
  const sections = [
    { id: 'lab', name: research },
    { id: 'studio', name: design },
  ];
  const projects = [
    { id: 'map', name: 'Atlas', sectionId: 'lab' },
    { id: 'books', name: zh ? '文献库' : 'Reading list', sectionId: 'lab' },
    { id: 'color', name: 'Studio', sectionId: 'studio' },
    { id: 'print', name: zh ? '排版与印刷' : 'Print layouts', sectionId: 'studio' },
    { id: 'empty', name: zh ? '草稿箱' : 'Drafts', sectionId: null },
  ];
  const paths = Object.fromEntries(
    items.slice(0, -1).map((it) => [it.id, '/Users/demo/Projects/' + it.folder]),
  );
  const permissions = {
    defaultMode: 'trusted',
    projects: { map: 'collaborative' },
    threads: { 'demo-5bda9f11': 'trusted' },
  };
  function result(args = {}) {
    const rows = args.cursor
      ? args.projectId === 'map'
        ? [{ ...items[1], id: 'demo-extra', title: items[1].title + ' II' }]
        : [items[0], { id: 'demo-00aac000', title: '<img onerror=alert(1)>', cwd: '/tmp/demo' }]
      : items.filter(
          (it) =>
            (!args.query || it.title.includes(args.query)) &&
            (!args.sectionId || it.sectionId === args.sectionId) &&
            (!args.projectId || it.projectId === args.projectId),
        );
    return {
      _meta: {
        'codex-chats/paths': paths,
        ...(!fallback ? { 'codex-chats/permissions': permissions } : {}),
      },
      structuredContent: {
        ...(fallback ? { permissions } : {}),
        items: rows,
        sections,
        projects,
        sidebarSource: window.source || 'desktop',
        nextCursor:
          !args.cursor &&
          (args.projectId === 'map' || (!args.sectionId && !args.projectId && !args.query))
            ? 'cursor-2'
            : null,
      },
    };
  }
  window.invoke = (args) => {
    const frame = document.querySelector('iframe').contentWindow;
    const send = (method, params) => frame.postMessage({ jsonrpc: '2.0', method, params }, '*');
    send('ui/notifications/tool-input', { arguments: args });
    send('ui/notifications/tool-result', result(args));
  };
  window.log = [];
  window.cancel = true;
  window.hold = false;
  window.fail = false;
  window.addEventListener('message', (e) => {
    const { id, method, params } = e.data;
    const reply = (x) => e.source.postMessage({ jsonrpc: '2.0', ...x }, '*');
    if (method === 'ui/initialize') reply({ id, result: { hostContext: { locale, theme } } });
    if (method === 'ui/notifications/initialized' && !fallback)
      reply({ method: 'ui/notifications/tool-result', params: result() });
    if (method !== 'tools/call') return;
    window.log.push(params);
    if (window.hold) return;
    const a = params.arguments;
    if (params.name === 'find_chats') return reply({ id, result: result(a) });
    if (window.fail)
      return reply({ id, result: { isError: true, content: [{ text: 'Mock failure' }] } });
    if (params.name === 'set_permission') {
      const changed = {};
      if (!window.cancel) {
        if (a.threadId || a.projectId) {
          const key = a.threadId ? 'threads' : 'projects',
            ref = a.threadId || a.projectId;
          changed[key] = {};
          if (a.mode === 'inherit') delete permissions[key][ref];
          else changed[key][ref] = permissions[key][ref] = a.mode;
        } else changed.defaultMode = permissions.defaultMode = a.mode;
      }
      return reply({
        id,
        result: {
          structuredContent: { text: 'Settings', cancelled: window.cancel, permissions: changed },
        },
      });
    }
    const text = zh
      ? '已完成不同缩放级别的基准测试。下一步是核对首屏加载时间和内存占用。'
      : 'Benchmarks ran at each zoom level. Next, check initial load time and memory use.';
    const data =
      params.name === 'last_reply'
        ? { text }
        : params.name === 'open_chat'
          ? { text: 'Opened' }
          : window.cancel
            ? { text: 'Cancelled', cancelled: true }
            : params.name === 'create_chat'
              ? {
                  text: 'Created',
                  threadId: 'demo-12345678',
                  cwd: a.cwd,
                  title: a.title,
                  folder: 'Atlas',
                }
              : { text: 'Sent' };
    reply({ id, result: { structuredContent: data } });
  });
  document.querySelectorAll('iframe').forEach((f) => {
    f.srcdoc = html;
  });
}
(async () => {
  const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || (fs.existsSync(chrome) ? chrome : undefined),
    headless: true,
  });
  try {
    for (const [locale, theme, fallback] of [
      ['zh-CN', 'light', false],
      ['en-US', 'light', false],
      ['en-GB', 'dark', true],
    ]) {
      const zh = locale === 'zh-CN';
      const page = await browser.newPage({
        viewport: { width: 1156, height: 689 },
        offline: true,
        deviceScaleFactor: 1.5,
      });
      page.setDefaultTimeout(3500);
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.setContent(hostMarkup);
      await page.evaluate(host, { html, locale, theme, fallback });
      const [a, b, c] = [0, 1, 2].map((i) => page.frameLocator('iframe').nth(i));
      const last = () => page.evaluate(() => log.at(-1));
      const click = (f, id) => f.locator('#' + id).click();
      const fill = (f, id, value) => f.locator('#' + id).fill(value);
      const value = (f, id) => f.locator('#' + id).inputValue();
      const visible = (f, id) => f.locator('#' + id).waitFor({ state: 'visible' });
      const row = (f, i) => f.locator('#chats button').nth(i).click();
      const message = zh
        ? '请汇总各级缩放的测试结果，并标出加载最慢的场景。'
        : 'Summarize the results by zoom level and flag the slowest scene.';
      const newTitle = zh ? '移动端地图性能' : 'Mobile map performance';
      const newMessage = zh
        ? '对比不同设备上的首屏加载时间。先整理测试方案，等我确认后再执行。'
        : 'Compare initial load times across devices. Draft a test plan and wait for my approval before running it.';
      await visible(b, 'directory');
      await click(b, 'recent');
      await click(c, 'recent');
      await row(b, 1);
      await click(b, 'read');
      await visible(b, 'replyBlock');
      await fill(b, 'message', message);
      await row(c, 1);
      await click(c, 'sameFolder');
      assert.equal(await value(c, 'cwd'), '/Users/demo/Projects/Atlas');
      await fill(c, 'title', newTitle);
      await fill(c, 'message', newMessage);
      await page.mouse.move(0, 0);
      await c.locator('#target').click();
      assert.equal(await a.locator('h1').textContent(), zh ? 'Codex 对话' : 'Codex Chats');
      assert.equal(await a.locator('#chats button').count(), 5);
      assert.equal(await a.locator('#browse').getAttribute('aria-pressed'), 'true');
      assert.equal(await a.locator('#groups button[data-project]').count(), 5);
      assert.deepEqual(
        await a
          .locator('#groups button[data-project]')
          .evaluateAll((rows) => rows.map((b) => b.dataset.project)),
        ['map', 'books', 'color', 'print', 'empty'],
      );
      assert.equal(await a.locator('#groups button[data-id]').count(), 1);
      if (process.env.UPDATE_SCREENSHOTS === '1' && theme === 'light') {
        await page.screenshot({ path: path.join(__dirname, '..', 'docs', locale + '.png') });
      }
      for (const width of [360, 286, 240]) {
        await page.evaluate(
          (width) =>
            document.querySelectorAll('iframe').forEach((f) => (f.style.width = width + 'px')),
          width,
        );
        for (const f of [a, b, c])
          assert.ok(
            await f.locator('body').evaluate((el) => el.scrollWidth <= el.clientWidth),
            'overflow ' + width,
          );
      }
      await page.evaluate(() =>
        document.querySelectorAll('iframe').forEach((f) => (f.style.width = '360px')),
      );
      const mode = async (frame, en, cn) =>
        assert.equal(await frame.locator('#currentMode').textContent(), zh ? cn : en);
      const set = async (frame, level, args) => {
        await frame.locator('#' + level + 'Mode').selectOption(args.mode);
        await frame.locator('#done:enabled').waitFor();
        assert.deepEqual(await last(), { name: 'set_permission', arguments: args });
      };
      await mode(a, 'Trusted', '信任');
      await mode(b, 'Trusted', '信任');
      await mode(c, 'Trusted', '信任');
      await click(b, 'send');
      await click(c, 'send');
      assert.equal(await b.locator('#confirm').textContent(), zh ? '发送' : 'Send');
      assert.equal(await c.locator('#confirm').textContent(), zh ? '新建并发送' : 'Create and send');
      assert.equal((await last()).name, 'last_reply');
      await click(c, 'cancel');
      await click(c, 'local');
      assert.ok(await c.locator('#projectRule').isHidden());
      assert.ok(await c.locator('#threadRule').isHidden());
      await set(c, 'default', { mode: 'strict' });
      assert.equal(await value(c, 'defaultMode'), 'trusted');
      await click(c, 'done');
      assert.equal(await value(c, 'message'), newMessage);
      await click(c, 'send');
      await click(c, 'confirm');
      await visible(c, 'message');
      assert.deepEqual(await last(), {
        name: 'create_chat',
        arguments: { cwd: '/Users/demo/Projects/Atlas', title: newTitle, message: newMessage },
      });
      assert.equal(await value(c, 'message'), newMessage);
      await click(b, 'confirm');
      await visible(b, 'message');
      assert.deepEqual(await last(), {
        name: 'send_to_chat',
        arguments: { threadId: 'demo-5bda9f11', message },
      });
      assert.equal(await value(b, 'message'), message);
      await click(b, 'back');
      await row(b, 0);
      assert.equal(await value(b, 'message'), '');
      await click(b, 'back');
      await row(b, 1);
      assert.equal(await value(b, 'message'), message);
      await page.evaluate(() => {
        window.cancel = false;
        window.fail = true;
      });
      await click(b, 'send');
      await click(b, 'confirm');
      await b.getByText('Mock failure').waitFor();
      assert.equal(await value(b, 'message'), message);
      await page.evaluate(() => {
        window.fail = false;
      });
      await click(b, 'send');
      await click(b, 'confirm');
      await b.getByText('Sent', { exact: true }).waitFor();
      assert.equal(await value(b, 'message'), '');
      await click(c, 'send');
      await click(c, 'confirm');
      await c.getByText('Created', { exact: true }).waitFor();
      assert.equal(await c.locator('#target').textContent(), newTitle);
      await click(c, 'open');
      await c.getByText('Opened').waitFor();
      assert.deepEqual(await last(), { name: 'open_chat', arguments: { threadId: 'demo-12345678' } });
      await click(c, 'back');
      assert.equal(await c.locator('#chats button').count(), 6);
      // The complete project list comes from the sidebar, not just the first page.
      const project = (id) => a.locator('button[data-project="' + id + '"]').click();
      const section = (id) => a.locator('button[data-section="' + id + '"]').click();
      const checkScope = async (args, count) => {
        await visible(a, 'scoped');
        await a.locator('#search:enabled').waitFor();
        assert.equal(await a.locator('#chats button').count(), count);
        assert.deepEqual(await last(), { name: 'find_chats', arguments: args });
      };
      const directory = async () => {
        await click(a, 'scope');
        await visible(a, 'directory');
      };
      await a.locator('#groups button[data-id]').first().click();
      assert.ok(
        (await a.locator('#targetMeta').textContent()).includes(zh ? '分区对话' : 'Section chat'),
      );
      await click(a, 'back');
      await project('print');
      await checkScope({ sectionId: 'studio', projectId: 'print' }, 0);
      await directory();
      await project('empty');
      await checkScope({ projectId: 'empty' }, 0);
      await directory();
      await section('lab');
      await checkScope({ sectionId: 'lab' }, 4);
      assert.ok((await a.locator('#chats').textContent()).includes('Atlas'));
      assert.ok((await a.locator('#chats').textContent()).includes(zh ? '分区对话' : 'Section chat'));
      await directory();
      await project('map');
      const scoped = { sectionId: 'lab', projectId: 'map' };
      await checkScope(scoped, 2);
      await mode(a, 'Collaborative', '协作');
      await click(a, 'local');
      assert.ok(await a.locator('#threadRule').isHidden());
      await set(a, 'project', { projectId: 'map', mode: 'strict' });
      await mode(a, 'Strict', '严格');
      await click(a, 'done');
      await row(a, 0);
      await mode(a, 'Trusted', '信任');
      await click(a, 'local');
      const threadId = 'demo-5bda9f11';
      await set(a, 'thread', { threadId, mode: 'inherit' });
      await mode(a, 'Strict', '严格');
      await set(a, 'project', { projectId: 'map', mode: 'collaborative' });
      await mode(a, 'Collaborative', '协作');
      await set(a, 'default', { mode: 'strict' });
      await mode(a, 'Collaborative', '协作');
      await click(a, 'done');
      await fill(a, 'message', 'Preview');
      await click(a, 'send');
      assert.equal(await a.locator('#confirm').textContent(), zh ? '请求本机确认' : 'Confirm on Mac');
      await click(a, 'cancel');
      await click(a, 'sameFolder');
      await mode(a, 'Strict', '严格');
      await click(a, 'back');
      await click(a, 'local');
      await set(a, 'project', { projectId: 'map', mode: 'inherit' });
      await mode(a, 'Strict', '严格');
      await set(a, 'default', { mode: 'trusted' });
      await mode(a, 'Trusted', '信任');
      await click(a, 'done');
      assert.equal(await value(a, 'message'), 'Preview');
      await click(a, 'back');
      const query = zh ? '渲染' : 'rendering';
      await fill(a, 'query', query);
      await click(a, 'search');
      await checkScope({ ...scoped, query }, 1);
      await click(a, 'more');
      await checkScope({ ...scoped, query, cursor: 'cursor-2' }, 2);
      await row(a, 1);
      await click(a, 'back');
      assert.equal(await value(a, 'query'), query);
      await directory();
      assert.equal(await value(a, 'query'), '');
      await click(a, 'recent');
      await click(a, 'more');
      await a.getByText('<img onerror=alert(1)>', { exact: true }).waitFor();
      assert.equal(await a.locator('img').count(), 0);
      assert.equal(await a.locator('#chats button').count(), 6);
      await row(a, 5);
      await click(a, 'sameFolder');
      assert.equal(await value(a, 'cwd'), '/tmp/demo');
      await click(a, 'back');
      await click(a, 'back');
      await click(a, 'browse');
      await section('studio');
      await a.locator('#chats button').nth(1).waitFor({ state: 'detached' });
      assert.equal(await a.locator('#chats button').count(), 1);
      await row(a, 0);
      await click(a, 'sameFolder');
      assert.equal(await value(a, 'cwd'), '');
      await click(a, 'back');
      await click(a, 'back');
      await fill(a, 'query', 'no-result');
      await click(a, 'search');
      await a.locator('#chats button').first().waitFor({ state: 'detached' });
      assert.deepEqual(await last(), {
        name: 'find_chats',
        arguments: { query: 'no-result', sectionId: 'studio' },
      });
      // Reused tabs accept section and project filters separately or together.
      for (const args of [
        { projectId: 'map' },
        { sectionId: 'lab' },
        { sectionId: 'lab', projectId: 'map' },
      ]) {
        const marker = args.projectId ? 'Atlas' : zh ? '研究' : 'Research';
        await page.evaluate((args) => window.invoke(args), args);
        await a.locator('#scopeName').filter({ hasText: marker }).waitFor();
        assert.equal(await value(a, 'query'), '');
        await click(a, 'search');
        await checkScope(args, args.projectId ? 2 : 4);
      }
      await page.evaluate(() => {
        window.source = 'codex';
        window.invoke({});
      });
      await visible(a, 'incomplete');
      assert.ok((await a.locator('#incomplete').textContent()).length > 0);
      // A second invocation by the host must refresh the existing panel tab.
      await page.evaluate(() => {
        const frame = document.querySelector('iframe').contentWindow;
        const send = (method, params) => frame.postMessage({ jsonrpc: '2.0', method, params }, '*');
        send('ui/notifications/tool-input', { arguments: { query: 'Again' } });
        send('ui/notifications/tool-result', {
          structuredContent: { items: [{ id: 'demo-11112222', title: 'Again' }], sections: [] },
        });
      });
      await a.getByText('Again', { exact: true }).waitFor();
      assert.equal(await value(a, 'query'), 'Again');
      await mode(a, 'Strict', '严格');
      await click(a, 'new');
      await fill(a, 'title', 'A'.repeat(62));
      assert.equal((await value(a, 'title')).length, 60);
      await fill(a, 'cwd', 'not-a-path');
      await fill(a, 'message', message);
      assert.ok(await a.locator('#send').isDisabled());
      await fill(a, 'cwd', '/tmp/demo');
      await fill(a, 'message', 'a\tb');
      assert.ok(await a.locator('#send').isDisabled());
      await fill(a, 'message', 'a'.repeat(601));
      assert.ok(await a.locator('#send').isDisabled());
      await fill(a, 'message', 'a\n'.repeat(12) + 'a');
      assert.ok(await a.locator('#send').isDisabled());
      await fill(a, 'message', 'b'.repeat(600));
      assert.ok(await a.locator('#send').isEnabled());
      await fill(a, 'message', 'a\n'.repeat(11) + 'a');
      assert.ok(await a.locator('#send').isEnabled());
      await click(a, 'send');
      await page.evaluate(() => {
        window.hold = true;
      });
      await click(a, 'confirm');
      assert.ok(await a.locator('#confirm').isDisabled());
      assert.ok(await a.locator('#cancel').isDisabled());
      await page.evaluate(() =>
        document
          .querySelectorAll('iframe')
          .forEach((f) =>
            f.contentWindow.postMessage(
              { jsonrpc: '2.0', method: 'ui/resource-teardown', id: 1000 },
              '*',
            ),
          ),
      );
      await a.locator('h1').waitFor({ state: 'detached' });
      assert.deepEqual(errors, []);
      console.log('PASS', locale, theme, fallback ? 'fallback search' : 'initial result');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
