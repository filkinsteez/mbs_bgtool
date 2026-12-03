import type { CallToolResult, McpServer } from '@modelcontextprotocol/server'
import { getPublicOrigin } from 'mcp-handler'
import { z } from 'zod'
import { EXPORT_FORMATS, PACK_IDS } from '@/light'
import { MAX_SHARE, MIN_COLORS_ON, MIX_STEP } from '@/light/color/mix'
import { POINT_REACH } from '@/tool/controls'
import { RATIO_MAX, SIDE_MAX, SIDE_MIN } from '@/tool/customSize'
import { DEFAULT_FILTER, FILTER_OPTIONS } from '@/tool/filterControl'
import { shareLink } from '@/tool/share'
import { SEED_MAX, SEED_MIN } from '@/tool/state'
import { describeState, optionNames, optionsText } from './describe'
import { LinkRequestError, makeLink, MOOD_NAMES, percent } from './links'

export const SERVER_INFO = { name: 'mbs-background-tool', version: '1.0.0' }

export const SERVER_INSTRUCTIONS =
  "Makes links to the MBS Background Tool, which makes background images in Meta's brand color packs. The tool draws the image in the browser, so these tools return links: open one and press Export in step 4 of the panel to download the image. Call list_background_options for the packs, colors, moods, formats and filters."

/** The tool's page, which opens a link's query. */
const TOOL_PATH = '/'

const point = z.array(z.number().min(-POINT_REACH).max(1 + POINT_REACH)).length(2)

const linkSettings = z.object({
  link: z.string().optional().describe('A link to the tool to start from. The other fields change its settings; fields left out keep them.'),
  mood: z.enum(MOOD_NAMES).optional().describe('The mood. sunrise when there is no link.'),
  option: z.string().optional().describe(`A picture option of the mood, by name: ${optionNames()}. It sets the seed and the line, so leave those out.`),
  pack: z.enum(PACK_IDS).optional().describe('The color pack. bold when there is no link.'),
  mix: z
    .record(z.string(), z.number().min(0).max(100))
    .optional()
    .describe(
      `Percent of the picture for each color of the pack, by color name, such as {"Meta Blue": 60, "Plum": 40}. Colors left out are off. At least ${MIN_COLORS_ON} colors, at most ${percent(MAX_SHARE)} each, in ${percent(MIX_STEP)} steps that add up to 100.`,
    ),
  seed: z.number().int().min(SEED_MIN).max(SEED_MAX).optional().describe('Each seed is a different design. Leave out seed and option for a random seed, like Shuffle.'),
  line: z
    .object({ from: point, to: point })
    .nullable()
    .optional()
    .describe('The line dragged on the picture, as [x, y] fractions of the frame from the top left. The light is strongest at from and reaches the far end of the look at to. null removes the line.'),
  format: z.enum([...EXPORT_FORMATS, 'custom']).optional().describe('An aspect ratio at 4K, a device id, or custom with size. 16:9 when there is no link.'),
  size: z
    .object({ width: z.number().int().positive(), height: z.number().int().positive() })
    .optional()
    .describe(`A custom size in pixels: each side ${SIDE_MIN} to ${SIDE_MAX}, the long side at most ${RATIO_MAX} times the short side. Sets the format to custom.`),
  filter: z.enum(FILTER_OPTIONS.map((option) => option.value)).optional().describe('none, grain or pixel. none when there is no link.'),
  strength: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe(`The filter's strength, 0 to 1, ${DEFAULT_FILTER.strength} by default. For Pixel it is Density: lower values give bigger blocks.`),
  asymmetrical: z.boolean().optional().describe('Pixel only: true for blocks in three sizes (the default), false for one block size on an even grid.'),
  lightMode: z.boolean().optional().describe('Primary and Atmospheric only: the picture sits on a White or Ice ground, which counts as no color.'),
})

const linkOnly = z.object({ link: z.string().describe('A link to the MBS Background Tool, or only its query.') })

const reply = (text: string, isError = false): CallToolResult => ({ content: [{ type: 'text', text }], ...(isError ? { isError } : {}) })

/** The link to the tool page on the host the request came to, as Share copies it, or only its path without a request. */
function linkTo(query: string, request: Request | undefined): string {
  return shareLink({ origin: request ? getPublicOrigin(request) : '', pathname: TOOL_PATH }, query)
}

function linkReply(link: string, summary: readonly string[], notes: readonly string[]): string {
  const changes = notes.length > 0 ? ['', 'Changed from the request:', ...notes.map((note) => `- ${note}`)] : []
  return [link, '', ...summary, ...changes].join('\n')
}

export function registerTools(server: McpServer): void {
  server.registerTool(
    'list_background_options',
    {
      title: 'List background options',
      description:
        'Lists what make_background_link takes: the moods and their picture options, the color packs with each color\'s hex and default share, the formats and devices with their pixel sizes, and the filters.',
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    () => reply(optionsText()),
  )

  server.registerTool(
    'make_background_link',
    {
      title: 'Make a background link',
      description:
        'Makes a link to the MBS Background Tool with these settings and lists what the picture has. Open the link and press Export in step 4 to download the image. Give link to change some settings of an existing link. Settings the tool would hold differently, such as a mix that is not on 5% steps, are listed under "Changed from the request".',
      inputSchema: linkSettings,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    (settings, ctx) => {
      try {
        const { state, query, notes } = makeLink(settings)
        return reply(linkReply(linkTo(query, ctx.http?.req), describeState(state), notes))
      } catch (error) {
        if (error instanceof LinkRequestError) return reply(error.message, true)
        throw error
      }
    },
  )

  server.registerTool(
    'read_background_link',
    {
      title: 'Read a background link',
      description:
        'Lists what a link to the MBS Background Tool shows: mood, pack, colors and their percentages, seed, line, format, filter and light mode. Returns the link as the tool writes it.',
      inputSchema: linkOnly,
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    ({ link }, ctx) => {
      const { state, query } = makeLink({ link })
      return reply(linkReply(linkTo(query, ctx.http?.req), describeState(state), []))
    },
  )
}
