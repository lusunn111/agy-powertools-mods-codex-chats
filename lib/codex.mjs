import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { info, Notice } from './contract.mjs';

const desktop =
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex';
export const binary =
  [desktop, '/opt/homebrew/bin/codex', '/usr/local/bin/codex'].find((x) => existsSync(x)) || 'codex';
// One short-lived, local, stdio-only Codex client. Never attach to a global TCP listener.
export class Client {
  constructor(bin) {
    this.completed = new Set();
    this.n = 0;
    this.pending = new Map();
    this.p = spawn(bin, ['app-server', '--stdio'], {
      cwd: homedir(),
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.p.stdin.on('error', () => {});
    this.p.once('error', () => this.stop());
    this.p.once('exit', () => this.stop());
    createInterface({ input: this.p.stdout, crlfDelay: Infinity }).on('line', (s) => {
      try {
        this.receive(JSON.parse(s));
      } catch {}
    });
  }
  send(o) {
    if (this.p.stdin.writable) this.p.stdin.write(JSON.stringify(o) + '\n');
  }
  receive(m) {
    if (m.method === 'turn/completed' && m.params?.turn?.id) {
      const key = m.params.threadId + ':' + m.params.turn.id;
      this.completed.add(key);
      if (this.onDone) this.onDone(key);
    }
    if (m.method && m.id !== undefined) {
      // No automatic approvals or forwarding of user input to Codex.

      const no = {
        'item/commandExecution/requestApproval': { decision: 'decline' },
        'item/fileChange/requestApproval': { decision: 'decline' },
        'item/permissions/requestApproval': { permissions: {}, scope: 'turn' },
        'item/tool/requestUserInput': { answers: {} },
      };
      this.send(
        no[m.method]
          ? { id: m.id, result: no[m.method] }
          : {
              id: m.id,
              error: { code: -32601, message: 'Interactive action requires the desktop app' },
            },
      );
      return;
    }
    if (!m.method) {
      const f = this.pending.get(m.id);
      if (f) {
        this.pending.delete(m.id);
        f(m);
      }
    }
  }
  stop() {
    this.ended = true;
    for (const f of this.pending.values()) f({ error: { message: 'closed' } });
    this.pending.clear();
  }
  request(method, params = {}) {
    if (this.ended) throw new Notice('Codex connection closed. 请检查本机 Codex 安装。');
    return new Promise((ok, bad) => {
      const id = ++this.n;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        bad(new Notice('Codex timed out. 请在原对话核对状态，避免重复发送。'));
      }, 20000);
      this.pending.set(id, (m) => {
        clearTimeout(timer);
        if (!m.error) return ok(m.result);
        const msg = m.error.message || '';
        const reason =
          msg === 'closed'
            ? 'Codex connection closed. 请检查本机 Codex 安装。'
            : /writer|locked|already (in use|active)|lock held|thread is busy/i.test(msg)
              ? 'Thread in use. 原对话被占用，未强行接管。请用「打开」回到 Codex。'
              : /provider.*mismatch|provider.*differs/i.test(msg)
                ? 'Provider mismatch. 模型提供方与原对话不一致，请回到 Codex。'
                : 'Codex request failed · ' + method + '，请在桌面端核实。未自动重试。';
        bad(new Notice(reason));
      });
      this.send({ method, id, params });
    });
  }
  async init({ projects = false } = {}) {
    await this.request('initialize', {
      ...(projects ? { capabilities: { experimentalApi: true } } : {}),
      clientInfo: { name: 'ag_codex_chats', title: 'Codex Chats', version: info.version },
    });
    this.send({ method: 'initialized', params: {} });
  }
  close() {
    if (this.closing) return;
    this.closing = true;
    if (this.p.stdin.writable) this.p.stdin.end();
    const t = setTimeout(() => {
      if (this.p.exitCode === null) this.p.kill('SIGTERM');
    }, 4500);
    t.unref();
  }
}
