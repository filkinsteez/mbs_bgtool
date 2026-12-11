import { z } from 'zod'
import { POINT_REACH } from '@/tool/controls'
import { SEED_MAX, SEED_MIN } from '@/tool/state'
import { NAMED_REGION_LIST } from './artDirection'
import { FILTER_DISPLAY_NAMES, MOOD_DISPLAY_NAMES, PACK_DISPLAY_NAMES } from './links'

const pointSchema = z.tuple([
  z.number().min(-POINT_REACH).max(1 + POINT_REACH),
  z.number().min(-POINT_REACH).max(1 + POINT_REACH),
])

export const dragLineSchema = z
  .object({
    from: pointSchema.describe('Normalized [x, y] where the light starts (strongest), 0..1 inside the frame, up to -0.5..1.5 outside.'),
    to: pointSchema.describe('Normalized [x, y] where the light ends (far side of the gradient).'),
  })
  .describe('Placement line in frame units from top-left. Pass null to clear and return to the seed default.')

export const customSizeSchema = z
  .object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .describe('Custom output dimensions in pixels (64 to 3840 per side, max 4:1 ratio).')

export const settingsPatchSchema = z.object({
  mood: z
    .string()
    .optional()
    .describe(`Mood by designer name: ${MOOD_DISPLAY_NAMES.join(', ')}. Defaults to Sunrise without sourceUrl.`),
  option: z
    .string()
    .optional()
    .describe('Mood preset option by name: Arch, Cross, Outer, or Inner (Sunrise); Bend, Horizon, or Wash (Contour). Sets seed and line. Not available for Rush.'),
  pack: z
    .string()
    .optional()
    .describe(`Approved color pack: ${PACK_DISPLAY_NAMES.join(', ')}. Defaults to Bold without sourceUrl.`),
  mix: z
    .record(z.string(), z.number().min(0).max(100))
    .optional()
    .describe('Color share percentages keyed by color name (e.g., {"Meta Blue": 60, "Plum": 40}). Omitted colors are off. At least 2 colors, max 90% each, 5% steps.'),
  seed: z
    .number()
    .int()
    .min(SEED_MIN)
    .max(SEED_MAX)
    .optional()
    .describe(`Design seed (${SEED_MIN} to ${SEED_MAX}). Same seed keeps the same composition across packs.`),
  line: dragLineSchema.nullable().optional(),
  format: z
    .string()
    .optional()
    .describe('Output size preset: 16:9, 9:16, 1:1, 4:5, a Figma device id/name (e.g., iphone-16, desktop), or custom (with size).'),
  size: customSizeSchema.optional(),
  filter: z
    .string()
    .optional()
    .describe(`Surface texture filter: ${FILTER_DISPLAY_NAMES.join(', ')}.`),
  strength: z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe('Filter strength from 0 to 1 (0.5 default). Strength for Grain; Density for Pixel (lower gives larger blocks).'),
  asymmetrical: z
    .boolean()
    .optional()
    .describe('Pixel filter only: true for adaptive 3-size blocks (default), false for an even 1:1 grid.'),
  lightMode: z
    .boolean()
    .optional()
    .describe('Primary (White ground) and Atmospheric (Ice ground) only. Ground color counts as 0% in the mix.'),
})

export const normalizedRectSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
})

export const artDirectionInputSchema = z.object({
  region: z
    .union([z.string(), normalizedRectSchema])
    .describe(`Target region for typography: named (${NAMED_REGION_LIST.join(', ')}) or normalized { x, y, width, height } in 0..1.`),
  textColor: z
    .string()
    .optional()
    .describe('Text color for contrast checks and preview headline: "white" (default), "black", or #RRGGBB hex.'),
  headline: z
    .string()
    .max(160)
    .optional()
    .describe('Optional headline copy rendered onto preview thumbnails only. Never written to Share URLs or exported JPEGs.'),
  minContrast: z
    .number()
    .min(1)
    .max(21)
    .optional()
    .describe('Target WCAG contrast ratio for the region (default 4.5 for AA normal text; 3.0 for AA large).'),
})

export const previewBackgroundsInputSchema = z.object({
  sourceUrl: z
    .string()
    .optional()
    .describe('Optional Share URL from this app to revise or branch from. Untouched settings are preserved.'),
  changes: settingsPatchSchema
    .optional()
    .describe('Base changes applied once to sourceUrl (or defaults) before generating variants.'),
  variants: z
    .array(settingsPatchSchema)
    .min(1)
    .max(6)
    .optional()
    .describe('Optional list of 1 to 6 variant deltas, each applied to the same base state.'),
  vary: z
    .enum(['placement', 'seed', 'option'])
    .optional()
    .describe('Automatically vary one dimension ("placement", "seed", or "option") while holding all other settings fixed.'),
  count: z
    .number()
    .int()
    .min(1)
    .max(6)
    .optional()
    .describe('Number of variations to return when using vary or artDirection (default 3, max 6).'),
  artDirection: artDirectionInputSchema
    .optional()
    .describe('Optional typography region and text color; ranks placement candidates by measured WCAG contrast and optionally previews headline copy.'),
})

export const exportBackgroundInputSchema = z.object({
  shareUrl: z
    .string()
    .describe('The selected Share URL from this app to render at full export dimensions and upload as a clean JPEG.'),
})

// ---- Output Schemas ----

export const resolvedSettingsOutputSchema = z.object({
  mood: z.enum(['Sunrise', 'Contour', 'Rush']),
  option: z.string().nullable(),
  pack: z.enum(['Primary', 'Atmospheric', 'Elemental', 'Bold']),
  mix: z.record(z.string(), z.number()),
  isDefaultMix: z.boolean(),
  lightMode: z.boolean(),
  seed: z.number().int(),
  line: z.object({ from: z.array(z.number()).length(2), to: z.array(z.number()).length(2) }).nullable(),
  format: z.string(),
  formatLabel: z.string(),
  dimensions: z.object({ width: z.number().int(), height: z.number().int() }),
  filter: z.enum(['None', 'Grain', 'Pixel']),
  strength: z.number().nullable(),
  asymmetrical: z.boolean().nullable(),
})

export const settingChangeOutputSchema = z.object({
  field: z.string(),
  before: z.unknown(),
  after: z.unknown(),
})

export const contrastReportOutputSchema = z.object({
  regionLabel: z.string(),
  region: normalizedRectSchema,
  textColor: z.string(),
  minContrast: z.number(),
  p05Contrast: z.number(),
  p10Contrast: z.number(),
  medianContrast: z.number(),
  meanLuminance: z.number(),
  passesAALarge: z.boolean(),
  passesAANormal: z.boolean(),
  passesAAA: z.boolean(),
})

export const getBackgroundOptionsOutputSchema = z.object({
  packs: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      tagline: z.string(),
      colors: z.array(z.object({ name: z.string(), hex: z.string(), defaultPercent: z.number() })),
      defaultMix: z.record(z.string(), z.number()),
      supportsLightMode: z.boolean(),
      lightModeGround: z.string().nullable(),
    }),
  ),
  moods: z.array(
    z.object({
      name: z.enum(['Sunrise', 'Contour', 'Rush']),
      description: z.string(),
      optionKind: z.enum(['Position', 'Shape']).nullable(),
      options: z.array(
        z.object({
          name: z.string(),
          seed: z.number().int(),
          line: z.object({ from: z.array(z.number()).length(2), to: z.array(z.number()).length(2) }).nullable(),
        }),
      ),
      supportsDragLine: z.boolean(),
      lineBounds: z.object({ min: z.number(), max: z.number() }),
    }),
  ),
  filters: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      strengthLabel: z.string().nullable(),
      defaultStrength: z.number().nullable(),
      supportsAsymmetrical: z.boolean(),
    }),
  ),
  formats: z.object({
    aspectRatios: z.array(z.object({ id: z.string(), label: z.string(), width: z.number().int(), height: z.number().int() })),
    devices: z.array(z.object({ id: z.string(), name: z.string(), group: z.string(), width: z.number().int(), height: z.number().int() })),
    custom: z.object({
      id: z.literal('custom'),
      minSide: z.number().int(),
      maxSide: z.number().int(),
      maxAspectRatio: z.number(),
    }),
  }),
  mixRules: z.object({
    stepPercent: z.number().int(),
    minColorsOn: z.number().int(),
    maxSingleColorPercent: z.number().int(),
  }),
  seedRange: z.object({ min: z.number().int(), max: z.number().int() }),
  artDirection: z.object({
    namedRegions: z.array(z.string()),
    textColors: z.array(z.string()),
  }),
})

export const previewBackgroundsOutputSchema = z.object({
  renderAvailable: z.boolean(),
  renderNote: z.string().optional(),
  sourceSettings: resolvedSettingsOutputSchema.optional(),
  variants: z.array(
    z.object({
      label: z.string(),
      shareUrl: z.string(),
      settings: resolvedSettingsOutputSchema,
      preview: z
        .object({
          width: z.number().int(),
          height: z.number().int(),
          mimeType: z.string(),
          hasHeadlineOverlay: z.boolean(),
        })
        .optional(),
      changedSettings: z.array(settingChangeOutputSchema).optional(),
      contrast: contrastReportOutputSchema.optional(),
      adjustedNotes: z.array(z.string()),
    }),
  ),
})

export const exportBackgroundOutputSchema = z.object({
  downloadUrl: z.string(),
  fileName: z.string(),
  width: z.number().int(),
  height: z.number().int(),
  bytes: z.number().int(),
  supersample: z.union([z.literal(1), z.literal(2)]),
  storage: z.enum(['vercel-blob', 'local-dev']),
  editorUrl: z.string(),
  settings: resolvedSettingsOutputSchema,
  retryReason: z.string().optional(),
})
