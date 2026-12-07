import { createMcpHandler } from 'mcp-handler'
import { registerTools, SERVER_INFO, SERVER_INSTRUCTIONS } from '@/mcp/server'

// Allow up to 300s on Vercel Fluid Compute for headless Chromium WebGL2 rendering and 4K exports.
export const maxDuration = 300

const handler = createMcpHandler(registerTools, {
  serverInfo: SERVER_INFO,
  instructions: SERVER_INSTRUCTIONS,
})

export { handler as GET, handler as POST }
