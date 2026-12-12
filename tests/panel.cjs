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
    ? ['01　查找本机对话', '02　续聊或读取回复', '03　同目录新建对话']
    : ['01　Find a local chat', '02　Read or continue', '03　Start a separate chat'];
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
    folder: ['Notes', 'Atlas', 'Atlas', 'Library', 'Studio'][i],
    updatedAt: new Date().setHours(14 - i, 30 + i, 0, 0) / 1000,
  }));
  const sections = [
    { id: 'lab', name: research },
    { id: 'studio', name: design },
  ];
  const paths = Object.fromEntries(
    items.slice(0, -1).map((it) => [it.id, '/Users/demo/Projects/' + it.folder]),
  );
  function result(args = {}) {
    const rows = args.cursor
      ? [items[0], { id: 'demo-00aac000', title: '<img onerror=alert(1)>', cwd: '/tmp/demo' }]
      : items.filter(
          (it) =>
            (!args.query || it.title.includes(args.query)) &&
            (!args.sectionId || it.section === sections.find((s) => s.id === args.sectionId).name),
        );
    return {
      _meta: { 'codex-chats/paths': paths },
      structuredContent: {
        items: rows,
        sections,
        nextCursor: args.cursor || args.sectionId || args.query ? null : 'cursor-2',
      },
    };
  }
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
      ['en-GB', 'light', false],
      ['en-US', 'dark', true],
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
      await c.locator('h2').click();
      assert.equal(await a.locator('h1').textContent(), zh ? 'Codex 对话' : 'Codex Chats');
      assert.equal(await a.locator('#chats button').count(), 5);
      await page.screenshot({ path: path.join(__dirname, locale + '.png') });
      for (const width of [360, 286, 240]) {
        await page.evaluate(
          (width) => document.querySelectorAll('iframe').forEach((f) => (f.style.width = width + 'px')),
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
      await click(b, 'send');
      await click(c, 'send');
      assert.equal((await last()).name, 'last_reply');
      await click(c, 'cancel');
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
      await click(a, 'more');
      await a.getByText('<img onerror=alert(1)>', { exact: true }).waitFor();
      assert.equal(await a.locator('img').count(), 0);
      assert.equal(await a.locator('#chats button').count(), 6);
      await row(a, 5);
      await click(a, 'sameFolder');
      assert.equal(await value(a, 'cwd'), '/tmp/demo');
      await click(a, 'back');
      await click(a, 'back');
      await a.locator('#section').selectOption('studio');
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
