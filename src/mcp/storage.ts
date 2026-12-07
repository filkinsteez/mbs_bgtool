import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

export class StorageUnavailableError extends Error {
  readonly dependency: string

  constructor(message: string, dependency: string) {
    super(message)
    this.name = 'StorageUnavailableError'
    this.dependency = dependency
  }
}

export interface StoredExport {
  readonly downloadUrl: string
  readonly storage: 'vercel-blob' | 'local-dev'
}

export const LOCAL_EXPORT_DIR = path.join(process.cwd(), '.mcp-exports')

function safeFileName(fileName: string): string {
  const cleaned = path.basename(fileName).replace(/[^a-zA-Z0-9._,-]/g, '-')
  return cleaned.endsWith('.jpg') ? cleaned : `${cleaned}.jpg`
}

function queryDigest(query: string): string {
  return createHash('sha256').update(query).digest('hex').slice(0, 12)
}

/**
 * Stores a rendered export JPEG and returns a downloadable URL. Uses Vercel Blob when configured
 * (`BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`); falls back to `.mcp-exports/` + local download route in local dev.
 */
export async function storeExportJpeg(input: {
  jpeg: Buffer
  fileName: string
  query: string
  origin: string
}): Promise<StoredExport> {
  const cleanName = safeFileName(input.fileName)
  const digest = queryDigest(input.query)
  const hasBlobConfig = Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)

  if (hasBlobConfig) {
    try {
      const { put } = await import('@vercel/blob')
      const blob = await put(`exports/${digest}/${cleanName}`, input.jpeg, {
        access: 'public',
        contentType: 'image/jpeg',
        addRandomSuffix: false,
        allowOverwrite: true,
        ttlDays: 7,
      })
      return { downloadUrl: blob.downloadUrl, storage: 'vercel-blob' }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new StorageUnavailableError(`Failed to upload exported JPEG to Vercel Blob: ${detail}`, '@vercel/blob')
    }
  }

  if (process.env.VERCEL === '1') {
    throw new StorageUnavailableError(
      'Vercel Blob is not configured for this deployment. Connect a Vercel Blob store (BLOB_READ_WRITE_TOKEN) to return downloadable export links.',
      '@vercel/blob (BLOB_READ_WRITE_TOKEN)',
    )
  }

  const storedName = `${digest}-${cleanName}`
  await mkdir(LOCAL_EXPORT_DIR, { recursive: true })
  await writeFile(path.join(LOCAL_EXPORT_DIR, storedName), input.jpeg)
  const base = input.origin.replace(/\/$/, '')
  return {
    downloadUrl: `${base}/api/mcp/download/${encodeURIComponent(storedName)}`,
    storage: 'local-dev',
  }
}
