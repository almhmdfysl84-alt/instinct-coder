## Optional MCP integration

An optional MCP stdio adapter talks to the existing local Instinct Coder gateway without replacing the WhatsApp session or original API endpoints.

See [docs/MCP.md](docs/MCP.md) for setup and security guidance.

```sh
INSTINCT_BRIDGE_KEY="<your-local-bridge-key>" node src/mcp-server.js
```
