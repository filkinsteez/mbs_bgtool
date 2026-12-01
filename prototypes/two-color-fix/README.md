# Two-color pictures without white

With White, Ice and the light colors off (Meta Blue with Near-black, Meta Blue with Plum, Slate with Near-black), the
design's brightest light used to show each color's palest shade, which is white. The stakeholders saw a third color
(2026-11-23), and the owner asked for the mixing of two colors to be revisited (2026-11-24). The cause and the first
candidates are in `prototypes/two-color/` on branch `agent/two-color`.

The owner turned down a capped version (the light leveling off at each color's swatch plus 0.2): "the blending of
colors there looks disgusting", "it looks way too uniform", "the transition falls off way too fast". A cap squeezes
the large bright area of Sunrise and Rush, about a quarter of the frame at L 0.85 to 0.94, into one shade.

## Options shown to the owner on 2026-11-30

1. Light blue instead of white: the bright half of the light moves down as a lower exposure would, most at the top
   and none in the darks, so the bright area keeps its spread (L 0.85 to 0.93 along Sunrise's diagonal becomes 0.71
   to 0.79) and its brightest point is a light Meta Blue.
2. As 1, with a hand-over between the colors four times as wide.
3. As 2, with each dark color's bright light kept nearer its swatch (Near-black slate navy, Plum mauve), which
   brought back a teal Forest band in Elemental with Lime off.

Dropped before the owner saw them: a looser cap (as flat as the turned-down version) and each color held to its own
top without the wider hand-over (a quick drop between the colors).

## Verdict

The owner picked option 1. It is in `src/light/color/stageNoWhite.ts`; the options and the per-render switch that
drew them are in this branch's history (commits before "No white in two-color pictures, the owner's pick").

## Scripts

- `final.mjs --out <dir>`: the owner's before and after pictures, today from a frozen copy of staging.
- `defaults-check.mjs [--base <rev>]`: every pack's default mix in every mood, light mode at its default mix and a
  two-color mix in light mode, drawn from a frozen copy of the base and from this worktree and compared pixel by
  pixel.
- `tools/profile.mjs`: Oklab lightness and chroma along lines through saved frames; `tools/same-frames.mjs`: whether
  pairs of saved frames match; `tools/sweep-diff.mjs`: the steps `scripts/light/slider-sweep.mjs` flags in one run
  and not in another.

## Slider steps

`scripts/light/slider-sweep.mjs` on staging (38bbfea8) and on this branch, every mood and pack at seeds 1 and 2:
29 flagged steps on staging, 57 here. White's own slider in Primary and Lime's in Elemental gain none. The 29 new
ones are Ice's last two steps in Atmospheric (its default holds 10%, so each step carries half the change, about 0.04
to 0.055 in mean Oklab against 0.005 around it), and one step on another color's slider wherever the 5% rounding moves
White (Primary) or Ice (Atmospheric) down 5% inside the fade, which carries a quarter or a half of the change between
small steps. Fading Primary over White's whole default 25% instead of 20% leaves 8 of its 11 new flags, each 4.1 to
5.2 times the steps around it.
