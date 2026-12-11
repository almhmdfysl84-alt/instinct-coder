# MCP server

Instinct Coder includes an optional MCP stdio adapter. It attaches to the existing shared local WhatsApp bridge and does not replace or modify the WhatsApp transport.

## Requirements
- Node.js >= 22.9.0
- Instinct Coder linked to WhatsApp using `instinct-coder setup`
- An active Instinct Coder session with its shared WhatsApp bridge running

## Start
Start Instinct Coder with its normal launcher first:

```sh
instinct-coder
```

Then configure the MCP host to launch:

```sh
node /absolute/path/to/instinct-coder/src/mcp-server.js
```

The MCP adapter reads the bridge key from the standard Instinct Coder settings file and discovers the active gateway port through the local `.bridge.sock` socket. It holds a socket lease for the lifetime of the MCP process so the shared gateway remains available while the MCP host is connected. Set `INSTINCT_CODER_STATE_DIR` or `XDG_STATE_HOME` only if Instinct Coder uses a non-default state directory.

The server uses MCP JSON-RPC over stdio. It must run on the same machine and under the same user account as Instinct Coder.

## Tools
- `check_instinct`: checks authenticated access to the local model endpoint.
- `ask_instinct`: sends a text prompt through the existing chat-completions endpoint and waits for the WhatsApp reply.

## Security and limitations
Keep the gateway bound to localhost and the rendezvous socket private; never expose the gateway directly to the internet. Treat the settings file as a secret because it contains the bridge key. This adapter supports text only; image support and remote HTTPS access are not included.
