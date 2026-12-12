import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { clean, fail } from './contract.mjs';

const run = promisify(execFile);
const script = fileURLToPath(new URL('./confirm.js', import.meta.url));
export function openDeepLink(url) {
  if (process.platform !== 'darwin') fail('Requires macOS. 需要 macOS。');
  return run('/usr/bin/open', [url], { timeout: 10000 });
}

export async function permit(thread, message, signal) {
  if (process.platform !== 'darwin') fail('Requires local macOS confirmation. 需要 macOS 本机确认。');
  const creating = !thread.id,
    sending = message !== undefined;
  const title = creating
    ? '新建 Codex 对话 / New chat'
    : sending
      ? '续聊 / Continue in Codex'
      : '读取回复 / Share with Antigravity';
  if (clean(thread.cwd) !== thread.cwd || thread.cwd.length > 1024)
    fail('Check the path in Codex. 请在 Codex 中核对路径。');
  const target = [clean(thread.name).slice(0, 98) || 'Untitled', thread.cwd, thread.id]
    .filter(Boolean)
    .join('\n');
  const caution = sending
    ? 'Codex 可能消耗额度、运行工具和修改文件。\nCodex can use credits, run tools and edit files.\n\n消息全文 / Message\n' +
      message
    : '将最多 4000 个字符交给 Antigravity，可能进入模型上下文与聊天记录。\nUp to 4,000 characters may enter the model context and chat history.';
  const body = target + '\n\n' + caution;
  return new Promise((resolve) => {
    const p = execFile(
      '/usr/bin/osascript',
      ['-l', 'JavaScript', script],
      { timeout: 60000, signal },
      (err, out) => resolve(!err && out.trim() === 'allow'),
    );
    p.stdin.on('error', () => resolve(false));
    p.stdin.end(JSON.stringify({ title, body }));
  });
}
