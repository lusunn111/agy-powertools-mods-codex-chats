import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { call } from './lib/chats.mjs';
import { info, mimeType, Notice, tools, uri } from './lib/contract.mjs';

export { call };
const capabilities = { tools: {}, resources: {} };
// MCP cancellation can dismiss a pending prompt. It cannot undo an accepted turn.
const inFlight = new Map();
async function rpc(q) {
  const p = q.params || {};
  switch (q.method) {
    case 'server/discover':
      return { capabilities, supportedVersions: ['2026-07-28'] };
    case 'initialize':
      return {
        capabilities,
        serverInfo: info,
        protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(
          p.protocolVersion,
        )
          ? p.protocolVersion
          : '2025-11-25',
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools };
    case 'tools/call': {
      if (inFlight.has(q.id)) throw -32600;
      const controller = new AbortController();
      inFlight.set(q.id, controller);
      try {
        return await call(p, { signal: controller.signal });
      } catch (e) {
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: e instanceof Notice ? e.message : 'Local connection failed. 请核对 Codex 是否可用。',
            },
          ],
        };
      } finally {
        inFlight.delete(q.id);
      }
    }
    case 'resources/list':
      return { resources: [{ uri, name: 'codex-chats', mimeType }] };
    case 'resources/templates/list':
      return { resourceTemplates: [] };
    case 'resources/read':
      if (p.uri !== uri) throw -32602;
      return {
        contents: [
          {
            uri,
            mimeType,
            text: readFileSync(new URL('panel.html', import.meta.url), 'utf8'),
            _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } },
          },
        ],
      };
    default:
      throw -32601;
  }
}
function out(m) {
  process.stdout.write(JSON.stringify(m) + '\n');
}
async function handle(line) {
  let q;
  try {
    q = JSON.parse(line);
  } catch {
    return out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
  }
  if (q?.method === 'notifications/cancelled' && q.id === undefined) {
    inFlight.get(q.params?.requestId)?.abort();
    return;
  }
  if (q?.id === undefined || !q.method) return;
  try {
    const result = await rpc(q);
    if (
      q.method === 'server/discover' ||
      q.params?._meta?.['io.modelcontextprotocol/protocolVersion'] === '2026-07-28'
    ) {
      result.resultType = 'complete';
      result._meta = { ...result._meta, 'io.modelcontextprotocol/serverInfo': info };
      if (!['tools/call', 'ping'].includes(q.method)) {
        result.ttlMs = 0;
        result.cacheScope = 'private';
      }
    }
    out({ jsonrpc: '2.0', id: q.id, result });
  } catch (e) {
    out({
      jsonrpc: '2.0',
      id: q.id,
      error: { code: typeof e === 'number' ? e : -32603, message: 'Request failed' },
    });
  }
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  input.on('line', handle);
  input.on('close', () => {
    for (const c of inFlight.values()) c.abort();
  });
}
