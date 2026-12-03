import { createMcpHandler } from 'mcp-handler'
import { registerTools, SERVER_INFO, SERVER_INSTRUCTIONS } from '@/mcp/server'

// MCP server (Streamable HTTP) whose tools make links to the tool. It runs in production too, unlike the other API routes.
const handler = createMcpHandler(registerTools, { serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS })

export { handler as GET, handler as POST }
