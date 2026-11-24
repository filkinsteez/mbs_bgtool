# Light mode for Primary and Atmospheric (prototype)

The stakeholders asked for a light mode on 2026-11-23 and the owner asked for it on 2026-11-24 ("lets add in a
light/dark mode for atmospheric and primary"). This folder draws the versions they described next to today's dark
look, from the same scenes, so the owner can pick one. Nothing here is in `src/` or the panel: each version is a patch
against `22fd6f9e`, and the control is described at the end but not built.

What was said:

- Concept file note: "Can we introduce a dark mode / light mode that makes the grounding color either white or black
  respectively". I read it as light mode on a white ground and dark mode on black, today's look.
- Chris Cusson: "if you have, like, a solid color background that the gradient sits on top of, you can toggle between a
  white background and a black background, and the colors would respond to that".
- Chantal: "leaning on white as a transition element, leaning on black instead, and giving control over that choice",
  starting with Atmospheric and Primary.
- Toga: "a more, you know, deep color, like what you have with the VR guys"; "with Contour, there's no way to make that
  feel optimistic and bright"; and later "maybe it's not necessarily, like, on-off, but maybe it's more like how bright
  or how intense versus how dark and moody".
- References (concept file frame 389:71): VR "metal" gradients, a silver-white field with soft grey streaks and a dark
  slate one going to navy.

## Files

- `patches/a-light-ground.patch`: version A and the in-between steps (`colorMix.ground`).
- `patches/b-meet.patch`: version B (`colorMix.meet`).
- `patches/light-mode.patch`: both. The sheets are drawn with it.
- `sheet.mjs`: draws the sheets. By default it builds a copy of `22fd6f9e`, applies `patches/light-mode.patch` there and
  draws from that copy, so it runs from this branch, whose `src/` is unchanged. `--src <tree>` draws a tree that already
  has a patch applied; `--set` picks sheets (`overview,main,white,steps,sweep,fade,seams,metal` or `all`).
- `check-today.mjs`: draws today's look from `22fd6f9e` and from a copy with a patch applied (its settings off) and
  compares the pixels.
- The sheets: `/Users/ericfilkins/Desktop/Vibing/mbs_bgtool/artifacts/light-mode/`, and `out/` here after a run.

```
node prototypes/light-mode/sheet.mjs --set all
node prototypes/light-mode/check-today.mjs --patch prototypes/light-mode/patches/a-light-ground.patch
```

The sheets:

- `overview.jpg`: every mood in both packs, seed 1, default mix, 16:9, in each version.
- `sunrise-primary-16x9.jpg` and the other eleven `<mood>-<pack>-<format>.jpg`: seeds 1 and 2, three mixes, each version.
  The mixes are the default, Meta Blue 80, and two colors (Primary: Meta Blue 50 and Near-black 50; Atmospheric:
  Steel 50 and Slate 50, the "metal" greys).
- `count-white-primary.jpg`, `count-ice-atmospheric.jpg` and `count-shares.json`: the two ways to count White and Ice.
- `slider-steps.jpg`: the ground in sixths from black to White or Ice.
- `meta-blue-steps-in-light-mode.jpg`: Meta Blue in 5% steps in version A.
- `fade-compare.jpg` and `seams-compare.jpg`: the choices inside A and B.
- `metal-compare.jpg`: `metal-frames.jpg` (portrait frames in A and at the 1/3 step) under a screenshot of the
  stakeholders' metal gradients from frame 389:71, put together by hand; the script draws only `metal-frames.jpg`.

## How each version works

Today the color stage keeps the design's luminance at every pixel and gives it the pack's colors. Light adds on black,
so where the light fades out the picture goes to black. Each version is a setting of the color stage, so they are all
drawn from the same scene: the same shapes, light positions, seed, drag and format. With the settings off, each patch
draws today's pixels (see Checks).

Dark is today's look.

A, Chris Cusson's: the ground under the light is White in Primary and Ice (`#F2F4F7`) in Atmospheric. Where a color's
light reaches its own hex's luminance, nothing changes, so pack colors keep their hexes there and bright light still
goes to white. Where its light is weaker, the light rises toward the ground's light instead of falling to black, and
the color shows its own paler shade at that light, from its ramp in `src/light/color/ramps.ts`. Meta Blue fades into
white through lighter blues instead of into black through navy. Each color fades from its own luminance: Near-black's
is 0.022 against Meta Blue's 0.145 and White's 1, so Near-black stays dark wherever its light reaches its hex. Those are
the dark accents. The light under a color's own counts as its square root, so a dim glow keeps a pale tint of its color;
counted in proportion, most of Contour's glow fades into the ground and the rim reads as a stroke. `fade-compare.jpg`
shows two other ways I tried. A plain mix of the light with the ground gave lavender tints where Meta Blue's dim navy
met white, and flat greys where Near-black faded. Fading through the colors' own shades fixed both.

B, Chantal's: where two colors' areas meet, the color passes through White or Ice (light) or through Near-black (dark),
in place of today's direct blend. The stage finds meetings on its grid with the test it already uses for meeting lines
between far-apart hues (the two shares trade places quickly and each color holds its own side), here applied to every
pair, so a broad overlap of two colors is not a meeting. On black, a White or Ice meeting rises the way the old bridge
light did (at most double the light, up to Oklab L 0.93), and a Near-black meeting is no lighter than Near-black's hex.
At `22fd6f9e` the stage draws no meeting lines in any pack, and its far-hue rule wouldn't reach these two packs anyway,
since only Meta Blue has real chroma; B adds a line for every pair. `seams-compare.jpg` shows the soft meetings used
here next to thin ones.

A and B together: the light ground, with meetings through White or Ice. On the light ground the meeting is the ground.

The two steps, for Toga's slider: the ground at 1/3 and 2/3 of White's or Ice's lightness, in White's or Ice's own
shade there. In Primary that is a slate blue and a light blue-grey; in Atmospheric a charcoal and a mid grey. The
colors fade into that ground the way they fade into White or Ice in A.

## Counting White and Ice in light mode

In light mode the ground is White or Ice, so a picture's white can't be told apart from White's own light. White's (or
Ice's) slider can then be counted two ways:

- Way 1, as White's share of the picture: everything that reads as White, ground included, counts toward White.
- Way 2, as no color's share, like the black ground today: the ground and White's light count toward nothing, White's
  slider has nothing to set, and the other colors' sliders read their share of the rest. Its picture is White (or Ice)
  off, with the other colors in their ratio.

What the pictures show, read with the color-shares reader (`scripts/light/lib/color-read.mjs`), seed 1, 16:9, version A:

| Mood | White (Ice) shown at a slider of 5 / default / 60, way 1 | Way 2: the other colors shown, against their sliders |
| --- | --- | --- |
| Sunrise Primary | 3 / 22 / 55 | MB 72, NB 28 against 67, 33 |
| Contour Primary | 86 / 86 / 95 | MB 81, NB 19 against 67, 33 |
| Rush Primary | 24 / 34 / 60 | MB 80, NB 20 against 67, 33 |
| Sunrise Atmospheric | 0 / 4 / 65 | MB 73, Steel 8, Slate 9, NB 9 against 67, 11, 11, 11 |
| Contour Atmospheric | 80 / 80 / 93 | MB 44, Steel 40, Slate 16, NB 0 against 67, 11, 11, 11 |
| Rush Atmospheric | 6 / 7 / 56 | MB 75, Steel 8, Slate 12, NB 6 against 67, 11, 11, 11 |

Way 2 reads better. Under way 1, White's number is set by how much empty ground the mood has: Contour reads 86% White
with White's slider at 5%, and the slider can't go under the ground's share. Under way 2 the sliders describe the
colors you see, as they do today with black. The gaps that remain (Contour Atmospheric's Near-black at 0, Rush
Primary's Meta Blue 13 points high) come from the stage solving its weights for the dark look; a light mode that lands
would need the solve to count light-mode pixels.

## What it looks like

Sunrise

- Primary, A: the dim corner and dim edges turn white, the blue band stays, and the far end keeps a navy edge where
  Near-black's light reaches its hex. Seed 1 is a clean, bright gradient. Seed 2 becomes level stripes of white, blue,
  white and grey, and at 9:16 its dark bottom becomes grey blotches on white. Where Meta Blue meets Near-black in dim
  light, a white line runs between them (seed 1, Meta Blue 80, 9:16).
- Atmospheric, A: a pale field with the blue band and grey streaks. The Steel and Slate mix gives a silver-white field
  with soft grey, the closest any frame comes to the light metal reference (`metal-compare.jpg`).
- B: dark lines (B dark) or grey-white lines (B light, A+B) along the band boundaries. In Atmospheric at 9:16 the greys
  meet in stacked bands, so the meetings become parallel lines and A+B turns them into stripes.
- Steps: little change, because Sunrise has hardly any unlit ground; the 2/3 step greys the dark end.

Contour

- Primary, A: a white page with the blue rim and a pale blue halo. The rim's white core disappears into the ground, and
  Near-black shows as dark grey strokes beside the rim. At 9:16 the frames are mostly empty white with a thin arc.
- Atmospheric, A: the same on Ice. The Steel and Slate mix gives grey rims on Ice.
- B: almost no change. Contour's colors hand over gradually along the outline and rarely meet sharply enough to count
  as a meeting; the few it finds give small grey patches on the haze in B light and white gaps in the rim in A+B
  (seed 2).
- Steps: at 1/3 the slate (Primary) or charcoal (Atmospheric) ground keeps the glow and reads well, close to the dark
  metal reference. At 2/3 the dusty blue-grey or mid-grey ground looks flat.

Rush

- Primary, A: blue streaks on white with grey bands where Near-black's light reaches its hex. Seed 2 at 9:16 has a grey
  smudge at the bottom.
- Atmospheric, A: silver-grey, white and blue streaks. The Steel and Slate mix gives silver streaks on a light field,
  near the light metal reference but with more contrast.
- B: dark or white outlines round every streak.
- Steps: the troughs go from navy to slate to grey.

## Problems

- A makes the dimmest parts of today's design the most visible. A small change in light near black becomes a large
  change from white to color, so dim structure that today's dark picture hides shows as grey blotches (Sunrise seed 2
  and Rush seed 2 at 9:16).
- In A, where Meta Blue meets Near-black in dim light, Meta Blue's light is under its own and turns pale while
  Near-black's is at its hex and stays dark, so a white line runs between them.
- In A, Contour loses the white core of its rim to the white ground, and at 9:16 most of the frame is empty.
- In A, Near-black at its default 25% in Primary gives grey bands and strokes. They read as metal in some frames and as
  smudges in others.
- B draws a line along every place two colors meet: dark cracks, grey-white lines in the dark, or white stripes. In
  Atmospheric they come out parallel, against AGENTS.md's "neighbouring boundaries are not parallel", and B dark makes
  meetings darker than both sides, against "the bridge between two hues is lighter, never darker than both sides". It
  does almost nothing in Contour.
- The steps change smoothly, but the middle of the range (1/2 to 2/3) is a dusty grey, neither dark and moody nor bright.
- The lens runs after the color stage, so its glare (0.06 in Sunrise and Contour) and Contour's bloom and veil now also
  spread the white ground's light. A color beside a large white area can come out a little lighter than its hex; I
  didn't measure how much.

## Checks

- With each patch applied and its settings off, `check-today.mjs` draws the same pixels as `22fd6f9e` in all 24 frames
  (every mood in both packs, seeds 1 and 2, 16:9 and 9:16, default mix).
- Each patch applies to `22fd6f9e`, type-checks, and the color stage's 90 unit tests pass with it. One of them reads
  the stage's last line as text, so the patches keep that line and add the light-mode branch before it.
- Small changes give small changes in A: Meta Blue in 5% steps (`meta-blue-steps-in-light-mode.jpg`) and the ground in
  sixths (`slider-steps.jpg`) change the picture in even steps with no color appearing or swapping.
- I looked at every sheet above; the notes in "What it looks like" come from them.

## Recommendation

I'd take A as the light mode, behind a toggle, and count White and Ice as no color (way 2). A is the only version
that gives the bright, optimistic pictures Toga asked for while keeping Meta Blue's color, and in Atmospheric with the
grey mixes it reaches the light metal reference. B doesn't suit these packs: it draws lines instead of blends, and in
Contour it does almost nothing. I wouldn't build the slider yet. Its dark end (1/6 to 1/3) is a good "dark and moody" look,
close to the dark metal reference, but its middle is dull grey. If the owner likes the 1/3 frames, a third position,
or a slider limited to the dark half, could come later.

Before A lands I'd fix the white line where Meta Blue meets Near-black in dim light, soften the grey blotches in dim
structure, and have the stage solve its weights on light-mode pixels so the sliders match what's shown.

## Proposed control (not built)

- A "Light mode" toggle in the Colors card ("1. Pick a color pack"), under the color sliders, shown only for Primary
  and Atmospheric, the way Asymmetrical shows only with Pixel (`src/tool/filterControl.ts`). Off is today's look.
- The tool state gets `light: boolean`, off by default (`src/tool/state.ts`). The link carries `mode=light` only while
  it is on (`toQuery`, `parseQuery`), so every existing link opens as before. History stores the link's query, and Share
  copies it, so both carry the setting with no other change.
- `Tool.tsx` builds the scene with `withColorMix`; light mode adds `ground: 1` to the scene's `colorMix` (from
  `a-light-ground.patch`). The preview and the export draw that scene, and history thumbnails are copied from the
  preview. `previewLoop.ts` copies `colorMix` when it solves the next slider steps ahead, and has to carry `ground` too.
  A history entry's spoken name (`entryName`) can add "Light".
- While light mode is on, White's row (Ice's in Atmospheric) is hidden and its share counts as 0, with the other colors
  keeping their ratio. Turning light mode off brings White or Ice back at its share.
- In Bold and Elemental the toggle is hidden and the scene ignores the setting; the link drops `mode=light` for them.
- If the slider is chosen instead: "Light" from 0 (today) to 100, and the link carries `light=<value>` only when it is
  not 0.
- AGENTS.md gets two exceptions: "Every background is light" (in light mode the ground is White or Ice and the colors
  fade into it through their own paler shades), and "Black backgrounds don't count toward any color" (in light mode the
  White or Ice ground doesn't count either).
