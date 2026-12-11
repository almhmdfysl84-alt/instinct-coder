import { createInterface } from 'node:readline';

const baseURL = (process.env.INSTINCT_BRIDGE_URL || 'http://127.0.0.1:8787/v1').replace(/\/$/, '');
const key = process.env.INSTINCT_BRIDGE_KEY;
const model = 'instinct-whatsapp';

function send(message) { process.stdout.write(JSON.stringify(message) + '\n'); }
function result(id, value) { send({ jsonrpc: '2.0', id, result: value }); }
function failure(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function request(path, options = {}) {
  if (!key) throw new Error('INSTINCT_BRIDGE_KEY is not set. Run instinct-coder setup first.');
  const response = await fetch(baseURL + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + key, ...(options.headers || {}) },
    signal: AbortSignal.timeout(190000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || 'Bridge returned HTTP ' + response.status);
  return body;
}

const tools = [
  { name: 'check_instinct', description: 'Check whether the local Instinct Coder WhatsApp bridge is reachable and authenticated.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'ask_instinct', description: 'Send a text task to Instinct through the existing WhatsApp bridge and wait for its reply.',
    inputSchema: { type: 'object', properties: { prompt: { type: 'string', minLength: 1, maxLength: 30000,
      description: 'The task or question to send to Instinct.' } }, required: ['prompt'], additionalProperties: false } },
];

async function callTool(name, args = {}) {
  if (name === 'check_instinct') {
    const data = await request('/models');
    return { content: [{ type: 'text', text: 'Instinct bridge is reachable. Model: ' + (data.data?.[0]?.id || 'unknown') }], isError: false };
  }
  if (name === 'ask_instinct') {
    if (typeof args.prompt !== 'string' || !args.prompt.trim() || args.prompt.length > 30000)
      throw new Error('prompt must be a non-empty string up to 30000 characters.');
    const data = await request('/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, messages: [{ role: 'user', content: args.prompt.trim() }] }),
    });
    const answer = data.choices?.[0]?.message?.content;
    if (typeof answer !== 'string') throw new Error('The bridge returned no text reply from Instinct.');
    return { content: [{ type: 'text', text: answer }], isError: false };
  }
  throw new Error('Unknown tool: ' + name);
}

async function handle(message) {
  if (!message || message.jsonrpc !== '2.0') return;
  const { id, method, params = {} } = message;
  if (method === 'notifications/initialized' || method === 'notifications/cancelled') return;
  if (method === 'initialize') return result(id, {
    protocolVersion: params.protocolVersion || '2024-11-05', capabilities: { tools: {} },
    serverInfo: { name: 'instinct-coder-mcp', version: '0.1.0' },
  });
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') return result(id, { tools });
  if (method === 'tools/call') {
    try { return result(id, await callTool(params.name, params.arguments || {})); }
    catch (error) { return result(id, { content: [{ type: 'text', text: error.message }], isError: true }); }
  }
  if (id !== undefined) failure(id, -32601, 'Method not found: ' + method);
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of input) {
  if (!line.trim()) continue;
  try {
    const message = JSON.parse(line);
    void handle(message).catch(error => { if (message.id !== undefined) failure(message.id, -32603, error.message); });
  } catch { /* Ignore malformed input; stdout is reserved for MCP messages. */ }
}
