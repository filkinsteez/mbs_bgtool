import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { LOCAL_EXPORT_DIR } from '@/mcp/storage'

const VALID_FILE = /^([a-f0-9]{12})-([a-zA-Z0-9._,-]+\.jpg)$/

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }): Promise<Response> {
  if (process.env.VERCEL === '1') {
    return new Response('Not available in serverless deployment; exports are served via Vercel Blob.', { status: 404 })
  }

  const { file } = await context.params
  const match = VALID_FILE.exec(file)
  if (!match) {
    return new Response('Invalid export filename.', { status: 400 })
  }

  const downloadName = match[2]
  const fullPath = path.join(LOCAL_EXPORT_DIR, file)
  try {
    const bytes = await readFile(fullPath)
    return new Response(bytes, {
      status: 200,
      headers: {
        'content-type': 'image/jpeg',
        'content-disposition': `attachment; filename="${downloadName}"`,
        'cache-control': 'no-store',
      },
    })
  } catch {
    return new Response('Export file not found.', { status: 404 })
  }
}
