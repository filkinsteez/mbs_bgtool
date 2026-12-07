import { GET as mcpGet, POST as mcpPost } from '@/app/mcp/route'

// Backward-compatible alias for clients connected to /api/mcp; canonical endpoint is /mcp.
export const maxDuration = 300

export { mcpGet as GET, mcpPost as POST }
