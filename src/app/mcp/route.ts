import { createMcpHandler, getPublicOrigin } from 'mcp-handler'
import { renderMcpLandingHtml, wantsHtmlLandingPage } from '@/mcp/landingPage'
import { registerTools, SERVER_INFO, SERVER_INSTRUCTIONS } from '@/mcp/server'

// Allow up to 300s on Vercel Fluid Compute for headless Chromium WebGL2 rendering and 4K exports.
export const maxDuration = 300

const handler = createMcpHandler(registerTools, {
  serverInfo: SERVER_INFO,
  instructions: SERVER_INSTRUCTIONS,
})

export async function GET(request: Request): Promise<Response> {
  if (wantsHtmlLandingPage(request)) {
    return new Response(renderMcpLandingHtml(getPublicOrigin(request)), {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        vary: 'Accept',
      },
    })
  }
  return handler(request)
}

export { handler as POST }
