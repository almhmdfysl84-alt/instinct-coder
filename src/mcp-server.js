import { createInterface } from 'node:readline';
import { createConnection } from 'node:net';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const state = resolve(process.env.INSTINCT_CODER_STATE_DIR ||
  join(process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state'), 'instinct-coder'));
const settingsPath = join(state, 'settings.json');
const socketPath = join(state, '.bridge.sock');
const model = 'instinct-whatsapp';

function send(message) { process.stdout.write(JSON.stringify(message) + '\n'); }
function result(id, value) { send({ jsonrpc: '2.0', id, result: value }); }
function failure(id, code, message) { send({ jsonrpc: '2.0', id, error: { code, message } }); }

async function connectBridge() {
  const settings = JSON.parse(await readFile(settingsPath, 'utf8'));
  const key = settings?.key;
  if (!/^[a-f0-9]{64}$/i.test(key || '')) {
    throw new Error('Instinct settings do not contain a valid bridge key. Run instinct-coder setup.');
  }

  const socket = createConnection({ path: socketPath });
  const port = await new Promise((resolvePort, reject) => {
    let data = '';
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error('Timed out waiting for the active Instinct bridge.'));
    }, 5000);
    const cleanup = () => {
      clearTimeout(timer);
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    const onError = (error) => {
      cleanup();
      reject(new Error('Could not connect to the active Instinct bridge: ' + error.message));
    };
    const onClose = () => {
      cleanup();
      reject(new Error('The Instinct bridge closed before providing its port.'));
    };
    const onData = (chunk) => {
      data += chunk.toString();
      if (data.length > 256) {
        cleanup();
        socket.destroy();
        reject(new Error('Invalid response from the Instinct bridge socket.'));
        return;
      }
      const newline = data.indexOf('\n');
      if (newline < 0) return;
      try {
        const value = JSON.parse(data.slice(0, newline));
        if (!Number.isInteger(value.port) || value.port < 1 || value.port > 65535) {
          throw new Error('Invalid bridge port.');
        }
        cleanup();
        resolvePort(value.port);
      } catch (error) {
        cleanup();
        socket.destroy();
        reject(error);
      }
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('close', onClose);
  });

  // Keep this lease socket open for the lifetime of the MCP process. The shared
  // bridge uses it to know that a client is still using the WhatsApp gateway.
  socket.on('error', () => {});
  socket.on('close', () => {
    process.stderr.write('Instinct MCP: the shared WhatsApp bridge lease was closed.\n');
  });
  return {
    key,
    baseURL: `http://127.0.0.1:${port}/v1`,
    close: () => socket.destroy(),
  };
}

const bridge = await connectBridge();

async function request(path, options = {}) {
  const response = await fetch(bridge.baseURL + path, {
    ...options,
    headers: { Authorization: 'Bearer ' + bridge.key, ...(options.headers || {}) },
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
    serverInfo: { name: 'instinct-coder-mcp', version: '0.2.0' },
  });
  if (method === 'ping') return result(id, {});
  if (method === 'tools/list') return result(id, { tools });
  if (method === 'tools/call') {
    try { return result(id, await callTool(params.name, params.arguments || {})); }
    catch (error) { return result(id, { content: [{ type: 'text', text: error.message }], isError: true }); }
  }
  if (id !== undefined) failure(id, -32601, 'Method not found: ' + method);
}

try {
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of input) {
    if (!line.trim()) continue;
    try {
      const message = JSON.parse(line);
      void handle(message).catch(error => { if (message.id !== undefined) failure(message.id, -32603, error.message); });
    } catch { /* Ignore malformed input; stdout is reserved for MCP messages. */ }
  }
} finally {
  bridge.close();
}
