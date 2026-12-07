import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { getPublicOrigin } from 'mcp-handler'
import { shareLink } from '@/tool/share'
import { toQuery } from '@/tool/state'
import {
  buildArtDirectionCandidates,
  measureRegionContrast,
  resolveArtDirection,
  resolveCandidateStates,
  scoreCandidate,
  type ContrastReport,
  type ResolvedArtDirection,
} from './artDirection'
import { buildBackgroundOptions, describeChanges, describeState, optionsText } from './describe'
import {
  allowedOriginsFor,
  DEFAULT_APP_ORIGIN,
  diffStates,
  LinkRequestError,
  readShareUrl,
  resolveSettings,
  resolveVariants,
  VARIANT_LABELS,
  type ResolvedVariant,
} from './links'
import {
  renderExport as defaultRenderExport,
  renderPreview as defaultRenderPreview,
  renderProbe as defaultRenderProbe,
  RenderUnavailableError,
  type RenderedExport,
  type RenderedPreview,
  type RenderedProbe,
} from './renderer'
import type { ExportRenderRequest, PreviewRenderRequest, ProbeRenderRequest } from './renderTypes'
import {
  exportBackgroundInputSchema,
  exportBackgroundOutputSchema,
  getBackgroundOptionsOutputSchema,
  previewBackgroundsInputSchema,
  previewBackgroundsOutputSchema,
} from './schemas'
import { StorageUnavailableError, storeExportJpeg, type StoredExport } from './storage'

export const SERVER_INFO = { name: 'mbs-background-tool', version: '2.0.0' }

export const SERVER_INSTRUCTIONS =
  'Creates, previews, art-directs, and exports Meta brand backgrounds using the MBS Background Tool. Call get_background_options first for approved packs, moods, formats, and filters. Use preview_backgrounds with an optional Share URL, base changes, variants, or artDirection to iterate on thumbnails and Share URLs. Use export_background on the selected Share URL to render and download the clean full-resolution JPEG.'

const TOOL_PATH = '/'
const PREVIEW_MAX_LONG_SIDE = 640
const PROBE_MAX_LONG_SIDE = 256

export interface McpRuntimeDeps {
  renderProbe: (origin: string, request: ProbeRenderRequest) => Promise<RenderedProbe>
  renderPreview: (origin: string, request: PreviewRenderRequest) => Promise<RenderedPreview>
  renderExport: (origin: string, request: ExportRenderRequest) => Promise<RenderedExport>
  storeExport: (input: { jpeg: Buffer; fileName: string; query: string; origin: string }) => Promise<StoredExport>
}

const DEFAULT_DEPS: McpRuntimeDeps = {
  renderProbe: defaultRenderProbe,
  renderPreview: defaultRenderPreview,
  renderExport: defaultRenderExport,
  storeExport: storeExportJpeg,
}

function originOf(request: Request | undefined): string {
  return request ? getPublicOrigin(request) : DEFAULT_APP_ORIGIN
}

function linkTo(query: string, origin: string): string {
  return shareLink({ origin, pathname: TOOL_PATH }, query)
}

function errorReply(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

function formatVariantSummary(entry: {
  label: string
  shareUrl: string
  state: ResolvedVariant['state']
  changedSettings: ResolvedVariant['changedSettings']
  contrast?: ContrastReport
  notes: string[]
  hasSource: boolean
}): string {
  const lines = [`Variant ${entry.label}: ${entry.shareUrl}`, ...describeState(entry.state)]
  if (entry.contrast) {
    const c = entry.contrast
    const level = c.passesAAA ? 'AAA' : c.passesAANormal ? 'AA normal' : c.passesAALarge ? 'AA large' : 'below AA'
    lines.push(`Contrast (${c.regionLabel}, ${c.textColor}): p05 ${c.p05Contrast}:1, p10 ${c.p10Contrast}:1, median ${c.medianContrast}:1, min ${c.minContrast}:1 (${level})`)
  }
  if (entry.hasSource) {
    lines.push(
      entry.changedSettings.length > 0 ? 'Changed from source:' : 'Changed from source: none',
      ...describeChanges(entry.changedSettings),
    )
  }
  if (entry.notes.length > 0) {
    lines.push('Adjusted:', ...entry.notes.map((note) => `- ${note}`))
  }
  return lines.join('\n')
}

export function registerTools(server: McpServer, deps: McpRuntimeDeps = DEFAULT_DEPS): void {
  server.registerTool(
    'get_background_options',
    {
      title: 'Get background options',
      description:
        'Returns approved color packs and hexes, designer mood names (Sunrise, Contour, Rush) and their options/controls, filter settings, output sizes (4K aspect ratios, Figma devices, custom limits), and art-direction regions.',
      outputSchema: getBackgroundOptionsOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => {
      const structured = buildBackgroundOptions()
      return {
        content: [{ type: 'text', text: optionsText() }],
        structuredContent: structured,
      }
    },
  )

  server.registerTool(
    'preview_backgrounds',
    {
      title: 'Preview backgrounds',
      description:
        'Generates labeled preview thumbnails, resolved settings, and Share URLs from an optional source Share URL, base changes, explicit variants or vary dimension, and optional artDirection (typography region contrast check and preview-only headline copy). Revisions report exact changedSettings while preserving untouched settings.',
      inputSchema: previewBackgroundsInputSchema,
      outputSchema: previewBackgroundsOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async (input, ctx) => {
      try {
        const origin = originOf(ctx.http?.req)
        const allowedOrigins = allowedOriginsFor(origin)
        const art: ResolvedArtDirection | undefined = input.artDirection ? resolveArtDirection(input.artDirection) : undefined

        // Determine whether art direction should search placement candidates or score explicit/varied variants.
        const searchArtCandidates = Boolean(art && !input.variants && !input.vary)
        let batch = resolveVariants(
          searchArtCandidates
            ? { sourceUrl: input.sourceUrl, changes: input.changes }
            : {
                sourceUrl: input.sourceUrl,
                changes: input.changes,
                variants: input.variants,
                vary: input.vary,
                count: input.count,
              },
          allowedOrigins,
        )

        let renderAvailable = true
        let renderNote: string | undefined

        if (searchArtCandidates && art) {
          const desiredCount = Math.min(VARIANT_LABELS.length, Math.max(1, input.count ?? 3))
          const candidatePatches = buildArtDirectionCandidates(batch.baseState, art, desiredCount)
          const candidates = resolveCandidateStates(batch.baseState, candidatePatches)

          try {
            const scored = []
            for (const candidate of candidates) {
              const probe = await deps.renderProbe(origin, { query: candidate.query, maxLongSide: PROBE_MAX_LONG_SIDE })
              const { report, frameLuminanceSpan } = measureRegionContrast(probe.rgba, probe.width, probe.height, art)
              scored.push({
                ...candidate,
                contrast: report,
                frameLuminanceSpan,
                score: scoreCandidate(report, frameLuminanceSpan, art.minContrast),
              })
            }
            scored.sort((a, b) => b.score - a.score)
            const picked = scored.slice(0, desiredCount)
            batch = {
              ...batch,
              variants: picked.map((item, index) => ({
                label: VARIANT_LABELS[index] ?? String(index + 1),
                state: item.state,
                query: item.query,
                settings: resolveSettings(item.state),
                changedSettings: batch.sourceState ? diffStates(batch.sourceState, item.state) : [],
                notes: [...batch.baseNotes],
              })),
            }
          } catch (error) {
            if (error instanceof RenderUnavailableError) {
              renderAvailable = false
              renderNote = `Preview rendering and contrast checks are unavailable on this runtime (blocked dependency: ${error.dependency}): ${error.message}. Share URLs below were still generated locally.`
              batch = {
                ...batch,
                variants: candidates.slice(0, desiredCount).map((item, index) => ({
                  label: VARIANT_LABELS[index] ?? String(index + 1),
                  state: item.state,
                  query: item.query,
                  settings: resolveSettings(item.state),
                  changedSettings: batch.sourceState ? diffStates(batch.sourceState, item.state) : [],
                  notes: [...batch.baseNotes],
                })),
              }
            } else {
              throw error
            }
          }
        }

        const content: CallToolResult['content'] = []
        const structuredVariants: Array<{
          label: string
          shareUrl: string
          settings: ResolvedVariant['settings']
          preview?: { width: number; height: number; mimeType: string; hasHeadlineOverlay: boolean }
          changedSettings?: ResolvedVariant['changedSettings']
          contrast?: ContrastReport
          adjustedNotes: string[]
        }> = []
        const textBlocks: string[] = []

        const overlay = art?.headline ? { text: art.headline, color: art.textColor, region: art.region } : undefined

        for (const variant of batch.variants) {
          const shareUrl = linkTo(variant.query, origin)
          let previewMeta: { width: number; height: number; mimeType: string; hasHeadlineOverlay: boolean } | undefined
          let contrast: ContrastReport | undefined

          if (renderAvailable) {
            try {
              const rendered = await deps.renderPreview(origin, {
                query: variant.query,
                maxLongSide: PREVIEW_MAX_LONG_SIDE,
                label: variant.label,
                ...(overlay ? { overlay } : {}),
                includeRgba: Boolean(art),
              })
              previewMeta = {
                width: rendered.width,
                height: rendered.height,
                mimeType: rendered.mimeType,
                hasHeadlineOverlay: Boolean(overlay),
              }
              if (art && rendered.rgba) {
                contrast = measureRegionContrast(rendered.rgba, rendered.width, rendered.height, art).report
              }
              content.push({ type: 'image', data: rendered.imageBase64, mimeType: rendered.mimeType })
            } catch (error) {
              if (error instanceof RenderUnavailableError) {
                renderAvailable = false
                renderNote = `Preview rendering is unavailable on this runtime (blocked dependency: ${error.dependency}): ${error.message}. Share URLs below were still generated locally.`
              } else {
                throw error
              }
            }
          }

          structuredVariants.push({
            label: variant.label,
            shareUrl,
            settings: variant.settings,
            ...(previewMeta ? { preview: previewMeta } : {}),
            ...(batch.sourceState ? { changedSettings: variant.changedSettings } : {}),
            ...(contrast ? { contrast } : {}),
            adjustedNotes: variant.notes,
          })

          textBlocks.push(
            formatVariantSummary({
              label: variant.label,
              shareUrl,
              state: variant.state,
              changedSettings: variant.changedSettings,
              contrast,
              notes: variant.notes,
              hasSource: Boolean(batch.sourceState),
            }),
          )
        }

        if (renderNote) textBlocks.unshift(renderNote)
        content.unshift({ type: 'text', text: textBlocks.join('\n\n') })

        const structured = {
          renderAvailable,
          ...(renderNote ? { renderNote } : {}),
          ...(batch.sourceState ? { sourceSettings: resolveSettings(batch.sourceState) } : {}),
          variants: structuredVariants,
        }

        return { content, structuredContent: structured }
      } catch (error) {
        if (error instanceof LinkRequestError) return errorReply(error.message)
        throw error
      }
    },
  )

  server.registerTool(
    'export_background',
    {
      title: 'Export background JPEG',
      description:
        'Renders the selected Share URL at full export pixel dimensions using the editor export rules (clean background, no preview labels or headlines), uploads the JPEG, and returns a downloadable link, filename, pixel dimensions, and editor URL.',
      inputSchema: exportBackgroundInputSchema,
      outputSchema: exportBackgroundOutputSchema,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ shareUrl }, ctx) => {
      try {
        const origin = originOf(ctx.http?.req)
        const allowedOrigins = allowedOriginsFor(origin)
        const state = readShareUrl(shareUrl, allowedOrigins)
        const query = toQuery(state)
        const editorUrl = linkTo(query, origin)
        const settings = resolveSettings(state)

        let exported: RenderedExport
        try {
          exported = await deps.renderExport(origin, { query })
        } catch (error) {
          if (error instanceof RenderUnavailableError) {
            return errorReply(
              `Export rendering failed on this runtime (blocked dependency: ${error.dependency}): ${error.message}\nOpen the editor link in a browser and press Export in step 4 instead: ${editorUrl}`,
            )
          }
          throw error
        }

        let stored: StoredExport
        try {
          stored = await deps.storeExport({
            jpeg: exported.jpeg,
            fileName: exported.fileName,
            query,
            origin,
          })
        } catch (error) {
          if (error instanceof StorageUnavailableError) {
            return errorReply(
              `Export rendered (${exported.width} × ${exported.height} px, ${exported.fileName}) but file hosting failed (blocked dependency: ${error.dependency}): ${error.message}\nEditor link: ${editorUrl}`,
            )
          }
          throw error
        }

        const structured = {
          downloadUrl: stored.downloadUrl,
          fileName: exported.fileName,
          width: exported.width,
          height: exported.height,
          bytes: exported.bytes,
          supersample: exported.supersample,
          storage: stored.storage,
          editorUrl,
          settings,
          ...(exported.retryReason ? { retryReason: exported.retryReason } : {}),
        }

        const text = [
          `Download: ${stored.downloadUrl}`,
          `File: ${exported.fileName}`,
          `Dimensions: ${exported.width} × ${exported.height} px (${(exported.bytes / 1e6).toFixed(2)} MB, ${exported.supersample}x)`,
          `Editor: ${editorUrl}`,
          ...(exported.retryReason ? [`Note: Fell back to 1x supersample (${exported.retryReason})`] : []),
        ].join('\n')

        return {
          content: [{ type: 'text', text }],
          structuredContent: structured,
        }
      } catch (error) {
        if (error instanceof LinkRequestError) return errorReply(error.message)
        throw error
      }
    },
  )
}
