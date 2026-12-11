# MCP server

Instinct Coder includes an optional standalone MCP stdio adapter. It calls the existing local HTTP gateway and does not replace or modify the WhatsApp transport.

## Requirements
- Node.js >= 22.9.0
- Instinct Coder linked to WhatsApp using `instinct-coder setup`
- The local HTTP gateway running
- The local bridge key

## Start
Run in the same environment as the gateway:

```sh
INSTINCT_BRIDGE_KEY="<64-character-key>" node src/mcp-server.js
```

Optional gateway URL: `INSTINCT_BRIDGE_URL=http://127.0.0.1:8787/v1`.

Configure the MCP host to launch `node /absolute/path/to/instinct-coder/src/mcp-server.js` and pass `INSTINCT_BRIDGE_KEY` through its environment. The server uses MCP JSON-RPC over stdio.

## Tools
- `check_instinct`: checks authenticated access to the local model endpoint.
- `ask_instinct`: sends a text prompt through the existing chat-completions endpoint and waits for the WhatsApp reply.

## Security and limitations
Keep the gateway bound to localhost; never expose port 8787 directly to the internet. Treat the bridge key as a password and never commit it. This initial adapter supports text only; image support and remote HTTPS access are not included.
