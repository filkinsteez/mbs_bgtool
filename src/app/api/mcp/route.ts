import { createMcpHandler } from 'mcp-handler'
import { isBrowserHtmlRequest, landingPageResponse } from '@/mcp/landingPage'
import { registerTools, SERVER_INFO, SERVER_INSTRUCTIONS } from '@/mcp/server'

// MCP server (Streamable HTTP) whose tools make links to the tool. It runs in production too, unlike the other API routes.
const handler = createMcpHandler(registerTools, { serverInfo: SERVER_INFO, instructions: SERVER_INSTRUCTIONS })

export async function GET(request: Request): Promise<Response> {
  if (isBrowserHtmlRequest(request)) return landingPageResponse(request)
  return handler(request)
}

export { handler as POST }
