<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

3D mode and the Meta symbol were removed on 2026-11-02 by owner decision. Do not bring them back unless the owner asks.
Later on 2026-11-02 the owner asked for crops of the Meta logo outline as Contour light shapes. Use the official path from git history (`git show 5efa956^:public/icon-fill.svg`). Never show the whole logo, and no 3D.
Contour's Halo layout of separate circles (a big ring with smaller rings beside it) was removed on 2026-11-11 by owner decision ("dont think we need this one"). Do not bring it back unless the owner asks.
On 2026-11-24 the owner cut Contour's rounded squares, the layouts Corner and Close ("lets cut the rounded rectangle squares and make sure the rest of the shapes are using the meta logo"), after the stakeholders agreed on 2026-11-23 to keep only the symbol. Every Contour layout is a crop of the Meta logo. Horizon and Wash, which were rings, crop a loop's outer curve and keep their light: light behind the edge with rays, and the soft wash. The seeds that drew a rounded square draw a logo crop turned a quarter, and every other seed keeps its design. Do not bring rounded squares or rings back as Contour shapes unless the owner asks.
On 2026-11-12 at 8:26 AM the owner asked for no major changes ("i think we're getting into a decent place so i dont want any major changes going in. i feel like we were flip flopping on quality yesterday"). The pictures at git tag `saved-2026-11-12` are the baseline. Only small fixes go in, each shown to the owner next to the baseline first. Rush's fixed color order and the Sunrise Elemental top-edge fix stay out unless he asks for them.

## Backgrounds are light (owner directive, 2026-11-02)

- Every background is light. Add light in linear RGB so colors blend
  seamlessly without mud: the bridge between two hues is lighter, never
  darker than both sides; every edge is soft; bright light goes smoothly
  to white. One exception, light mode (below): there the ground is White
  or Ice, and the colors fade into it through their own paler shades.
  A second exception, pictures with no white or light color on (below):
  there the brightest light stays a light shade of the colors that are
  on.
- Light mode (owner, 2026-11-25: "Yes: version A behind a 'Light mode'
  toggle in the Colors card (Primary and Atmospheric only), White/Ice
  hidden and counted as no color, with the three fixes first"). It
  answers the concept file note of 2026-11-23 ("Can we introduce a dark
  mode / light mode that makes the grounding color either white or black
  respectively"), Chris Cusson ("if you have, like, a solid color
  background that the gradient sits on top of, you can toggle between a
  white background and a black background, and the colors would respond
  to that"), Toga ("with Contour, there's no way to make that feel
  optimistic and bright") and the owner on 2026-11-24 ("lets add in a
  light/dark mode for atmospheric and primary"). The prototype and its
  other versions are in `prototypes/light-mode/`.
  - A "Light mode" toggle under the color sliders in step 1, only for
    Primary and Atmospheric, off by default. Off is the dark look, pixel
    for pixel as before. The link has `mode=light` only while it is on;
    Bold and Elemental ignore it and leave it out of the link.
  - The ground is White in Primary and Ice in Atmospheric. While light
    mode is on, White's row (Ice's) stays in its place, greyed out at 0%,
    and can't be changed, so the rows under it don't move up (owner,
    2026-11-30: "i dont like how these jump (we're removing a color) we
    should probably just disable"); the other colors keep their ratio on
    5% steps. Turning it off brings White or Ice back at the share it
    had.
  - Where a color's light reaches its own hex's luminance nothing
    changes. Where it is weaker, the color rises toward the ground
    through its own paler shades (its ramp) instead of falling to black.
    Meta Blue and Steel keep a pale tint of themselves where their light
    is dim.
  - Dark colors (Near-black, and Slate mostly) stay dark where their
    light reaches their hex. Where their light changes slowly they fade
    into the ground under 80% of their own light, so faint structure in a
    dim room, which the dark look hides, doesn't show as grey blotches;
    where it falls fast they fade like Meta Blue, so edges stay soft.
    Round a dark color shown at its own light the picture keeps the dark
    look, so Meta Blue meets Near-black through its own deep shade, not
    a white line.
  - The share solve counts each color as the light-mode picture shows
    it, with White and Ice as no color. `color-shares.mjs --light` and
    `slider-sweep.mjs --light` check light mode.
  - Brighter light mode (owner, 2026-12-07: "theres like indiscernable
    difference between light and dark mode... light mode was like almost
    white with the blue hues", picking Option 2 from
    `artifacts/light-mode-bright/compare.jpg`): replaces the per-color
    threshold and kept-dark suppression with one monotone curve from each
    design's ambient floor (White or Ice ground) to softened peak shades
    of Meta Blue and the darker accents along their ramps
    (`LIGHT_MODE_CURVE` in `src/light/color/stageLight.ts`), so Contour
    Wash, Sunrise, Rush, and Contour Bend/Horizon all read as bright and
    mostly White or Ice with clean blue hues, while Dark mode (Off) stays
    pixel-identical.
- Pictures with no white or light color on (owner, 2026-11-30, picking
  "light blue instead of white" from three options). It answers the
  stakeholders on 2026-11-23 ("white is off, but you still see white, so
  it feels kind of broken"; with Plum turned up, "it's like we're seeing
  3 instead of 2") and the owner on 2026-11-24 ("right now you can get
  two of similar color blue + dark blue but there is white in the
  middle, so we might need to revisit our logic for mixing two colors").
  - With White, Ice and the light colors (Cyan, Yellow, Lime) off, the
    bright half of the light moves down the way a lower exposure would:
    most at the very top, none in the darks. The light keeps its whole
    rise and fall, and its brightest point is a light shade of the
    lightest color that is on (a light Meta Blue), not white. A grey
    pair (Slate and Near-black) keeps a light grey shine. Thin lines
    brighter than the rest level off just over that light shade. A dark
    color's pale shades keep some of its color, so Primary's Near-black
    goes a light slate blue, not grey (`src/light/color/stageNoWhite.ts`).
  - It fades in evenly per slider step as White, Ice and the light
    colors go down: over their last 20% in Primary and Bold, and over
    the last 10% of Lime or Ice in Elemental and Atmospheric, whose
    default mixes hold 10%. The default mixes draw as before, and so
    does light mode, whose White or Ice ground counts as White on.
  - The owner turned down a version that capped the brightest light
    ("but the blending of colors there looks disgusting", "it looks way
    too uniform", "and the transition falls off way too fast"). He did
    not pick the options with a wider blend between the colors or with
    the dark color kept darker. The prototype is in
    `prototypes/two-color-fix/`, and the options are in its git history.
  - With a light color on, pictures keep their white or cream. On
    2026-12-02 the owner said no to a version in which any picture with
    exactly two colors kept its brightest part a light shade of them
    (Yellow with Orange-red a light apricot, not cream; Cyan with Meta
    Blue a light aqua, not near-white), after seeing it next to the
    picture he had sent on 2026-12-01 with Yellow 15% and Orange-red 85%
    ("im still seeing white inbetween colors"). It is on branch
    agent/two-color-light (d4b555cb). Don't bring it back unless he asks.
- Boundaries between colors are organic. They curve, drift and change
  softness along their length, and neighbouring boundaries are not
  parallel. No straight, ruler-like or evenly spaced boundaries.
- Pack hexes and hue order were updated on 2026-12-10 (owner, Figma
  section `489:16423`) to match Saffron's hexes and allowed transition
  pairs (`src/light/color/packs.ts`, `src/light/color/saffron.ts`).
  Packs never mix.
  - Primary: White `#FFFFFF`, Meta Blue `#0064E0`, Near-black `#1C2B33`
  - Atmospheric: Meta Blue `#0064E0`, Ice `#D7E7EE`, Steel `#7CA0B7`,
    Slate `#53606A`, Near-black `#1C2B33`
  - Elemental: Tan `#B69D74`, Forest `#174A3A`, Lime `#D4F57A`,
    Meta Blue `#0064E0`, Plum `#410740`
  - Bold: Meta Blue `#0064E0`, Cyan `#25C8EE`, Yellow `#FFD61E`,
    Orange-red `#FF4F00`
  - When middle colors are off, active colors reorder to avoid Saffron's
    disallowed pairs (for example Bold without Cyan orders Meta Blue,
    Orange-red, Yellow; Atmospheric avoids Meta Blue beside Slate).
- Sunrise (`sunset.merged`, updated 2026-12-10/11, Figma `469:6` and
  `469:7`): built from broadly blurred 10:1 crops of the official Meta
  symbol (`src/light/recipes/sunset/symbolField.ts`, `symbolCrops.ts`,
  `src/light/color/sunsetStage.ts`), using pack-only Oklab transitions
  sized by the sliders. On 2026-12-11, following Chris Cusson's feedback
  ("I'd go further and just remove the drag feature all together. I
  wonder if the solution to start is just have these 4 (or similar)
  locked crops and the only thing you can mess with is the colors"), the
  owner locked Sunrise to its four single-row Position tiles (`Arch`,
  `Cross`, `Outer`, `Inner`, seeds 1–4): Sunrise has no Shuffle button,
  no canvas dragging (`cursor: default`), no drag hint pill, and no drag
  arrow or motion path overlay. Any higher seed wraps onto `1..4`
  (`((seed - 1) % 4) + 1`), and `from`/`to` URL params are ignored and
  stripped on Sunrise. Sunrise timeline playback, scrubbing, duration,
  and Export video still animate each locked crop along its built-in
  default reveal path without drawing an arrow or writing `from`/`to`.
  Contour and Rush stay unchanged (both keep canvas dragging, the drag
  hint, the motion path overlay, and Shuffle).
- Colors that are neighbours in the hue order blend through the color
  between them, as on the owner's slide (owner, 2026-11-11): Cyan fades
  through green into Yellow, and Meta Blue through indigo into Plum. The
  blend keeps its color and never goes grey or brown. For neighbours this
  replaces the lighter bridge and the lighter meeting line.
- Changing the color pack keeps the design (owner, 2026-11-09): the same
  mood, seed, drag and format give the same shapes, light positions and
  light and dark layout in every pack, and only the colors change. Shuffle
  gives a new design. One exception (owner, 2026-11-10): where two colors
  far apart in hue meet and are not neighbours in the hue order, the
  light along that thin meeting line rises so
  the meeting reads lighter instead of grey, and how much it rises may
  differ by pack. Shapes, light positions and the light and dark layout
  stay the same. The color sliders, like the pack, change only the
  colors.
- The color sliders set the picture's color makeup: each color covers its
  set share of the picture's colored area (owner, 2026-11-11: "as long
  as the sliders represent the color makeup and they're as close as
  possible to the actual color swatches thats fine").
  - A color takes the light nearest its own swatch first and reaches into
    brighter or dimmer light only as far as its share needs, in paler or
    deeper shades of itself that stay as close to the swatch as that
    light allows.
  - Cranking a slider must make the picture mostly that color, near its
    swatch, in every mood.
  - Black backgrounds don't count toward any color. In light mode the
    White or Ice ground doesn't count either.
  - The sliders move in 5% steps in every pack, and every percentage they
    set is a multiple of 5 (stakeholders, 2026-11-23: "Can we round out
    these numbers and lock them simple numbers like maybe 5, 20, 50,
    ...?"; owner, 2026-11-24, who chose 5% steps with round default
    mixes). They replace the steps the owner asked for on 2026-11-11
    ("segmented. so in 25% increments", "or 20 if there are 5 colors"),
    which were 25% in Primary and Bold and 20% in Elemental and
    Atmospheric. Each color that is on keeps 5% or more and goes up to
    90%, or less while more colors are on, since each of them keeps its
    5%. A link without `mix=` opens on the default mix, so links made
    before 2026-11-24 without one show the new defaults. A link with
    `mix=` keeps its own percentages, even ones that aren't multiples of
    5, until a slider moves. The sliders show DialKit's marks every 10%.
  - One color at 100% was tried and taken out on 2026-11-17. At 2:27 PM
    the owner asked for it ("can we make it so you can 100% of one color
    and its just mixed with white?"), and at 4:39 PM, after seeing every
    color at 100% with white, he said "mmm i dont like just one color".
    The sliders stop short of 100% again, as before (at 90% at most
    since 2026-11-24). The change is saved in
    `artifacts/color-100/one-color.patch` (with `stageSolo.ts` beside it)
    in case he asks for it again.
  - On 2026-11-11 at 6:03 PM the owner had the color stage rolled back to
    the 2:36 PM version (28a0ebd2), which he had said "feels more inline
    with expected behavior". The later versions broke the gradient
    elsewhere ("the gradient and control is still fucked. it was working
    earlier today"). Change the stage only in small steps, each shown to
    the owner on a full before-and-after sheet before it lands.
  - In Contour no color paints the faint haze far from the rim in a deep
    shade of a light color. Counting shares by area over all the haze had
    painted small colors over the dark top as a maroon field ("looking
    splotchy as hell"). The fix of 7:00 PM (a9aadb02) counted shares by
    light instead, but it lost the warm colors along the rim, Elemental's
    purple haze and Atmospheric's blue arc. At 8:50 PM the owner chose to
    build out Research's proposal (report 5): near the rim colors count by
    area again, and the haze far from strong light goes to Meta Blue's dim
    glow or a darker pack color that suits it (Plum, Forest) and counts
    toward no share. It lands only after he sees it side by side. On
    2026-11-12 at 7:20 AM, after a hard refresh of his browser, the owner
    said the current Contour (a9aadb02) "looks way better now. we can keep
    whats in there currently", so that build-out is on hold.
- Small changes give small changes (owner, 2026-11-11: "colors pop in and
  out from really small adjustments"). A slider step or a drag of a few
  pixels changes the picture in proportion. No color appears or
  disappears, and nothing swaps sides. Every choice the stage or a look
  makes blends over a range instead of switching. The line sweep and a
  slider-step sweep show no color jumps.
- Dragging moves the light and keeps the picture's colors (owner,
  2026-11-11: "dragging control to change color often overrides all
  original colors to just meta blue it should retain its original"). The
  pack colors a seed shows at its default view stay in the picture under
  any drag; a drag never turns them into Meta Blue.
- The color stage is always on, with no user setting (owner, 2026-11-11:
  "should be on and not a setting surfaced to users"). The preview, the
  export and the history all render through it.
- Build systems, not copies. Shapes, light and packs combine with the
  seed into endless backgrounds. The moodboard references test whether
  the system reaches the needed quality; matching them is not the goal,
  so no special cases that only serve one reference.
- Light behaves like real light, or close to it. Light from every point
  of a source adds up, seen through haze and a lens. No glow computed
  from the distance to the nearest edge: it makes creases at corners
  and pinch points that real light never has.
- No light at pinch points (owner, 2026-11-09: "no light at these pinch
  points for contour rim"). Along a Contour outline the light fades to
  dark before a sharp tip or a corner that turns sharply, and the hot
  spot stays on smooth stretches.
- Forms are soft, organic and rounded, never hard or angular (owner,
  2026-11-10: "forms should be soft, organic, rounded, not hard and
  angular"). No straight runs, sharp corners or pinch points in a shape.
  Blur is soft and smooth, never streaky, and each color's light spreads
  into the colors around it.
- Reference images are visual targets only. Never feed reference pixels
  to the renderer.
- Every visual change gets a visual audit: render it, put it next to the
  target, and look at the images. Code checks are not enough.
- Sunrise (the old Sunset) and Contour first, then Rush (the old Warp
  Speed; its moodboard is node 4:439 of the concept file; the owner
  started it on 2026-11-09). Filters: Grain and Pixel. The owner removed
  ASCII on 2026-11-09, and a Paper filter on 2026-11-12 ("no paper"); don't
  bring either back unless he asks.
- Sunrise's gradient follows the drag arrow at any angle, like a design
  tool's gradient tool: its bands cross the frame at right angles to the
  arrow and stack along it (owner, 2026-11-11: "here i'm dragging left to
  right and the gradient is drawing bottom to top. it should follow the
  drag direction of the arrow"). The horizon tilt limits of 2026-11-04 no
  longer apply to Sunrise. The owner repeated it on 2026-11-11 at 2:46 PM:
  "sunrise drag control is not respecting drag direction again. i thought
  we fixed this? fix it."
  - The light is strongest where the drag starts and runs along the arrow;
    at the arrow's end the gradient has reached its far colors.
  - Drag left to right: upright bands, stacked left to right.
  - Drag bottom to top: level bands, stacked bottom to top.
  - Drag on a diagonal: bands at right angles to that diagonal, stacked
    along it. Drags from a corner give bands across the frame, not fans or
    a V.
  - The bands stay organic: they curve and drift and are never parallel.
  - A drag never changes which colors show or their shares.
  - The tilt comes from the drag only; seeds don't tilt the default view
    (owner, 2026-11-12: "tilt should be controlled by drag not random seed").
  - A test in the repo checks the direction. Don't change Sunrise's drag
    handling unless it passes.
  - The colors lie along the arrow in a fixed order for each pack: the
    pack's lighter end at the drag start, its dark end toward the arrow's
    end and on the dim ground at the start (navy in Bold), never brown or
    maroon. A small drag or slider step never flips the order (76cadf81,
    approved by the owner on 2026-11-11 at 8:43 PM after his report at
    7:07 PM: "unpredictability with spots and color direction flips of
    the gradient").
  - With Meta Blue set low, the dim far side of the picture turns navy
    instead of light colors stretching into it, and that navy counts
    toward no color's share, so Yellow and Cyan meet through green, not
    olive (owner, 2026-11-12). The owner accepted that the Meta Blue
    slider then barely changes the picture between about 5% and 28%.
- Rush is soft, with its light smeared along each band like a long
  exposure (owner, 2026-11-11, approving the round 27 candidate: "Yes,
  this is it"). A few seeds may look alike in Rush ("OK, a few
  near-repeats are fine"), so its alike check is reported, not a gate.
  Which way Rush's colors run comes from the pack's default mix, so a
  slider step never flips them (owner, 2026-11-12).
- Owner feedback of 2026-11-09 (concept file node 86:380) changes the
  panel:
  - Three moods, each one option with no Look picker: Sunrise, Contour
    and Rush. Each mood's looks merge into one look that keeps some
    variety, with fewer variations so the results look branded. Code ids
    such as `sunset.bands` stay.
  - Controls stay minimal for non-designers: Shuffle, and the filter's
    Strength. The light's Strength slider (removed by the owner later on
    2026-11-09), Softness and the mood controls (Light position, Horizon)
    are gone, and looks are softer in general. No Seed slider (owner,
    2026-11-06).
  - The panel is four numbered steps, top to bottom: "1. Pick a color
    pack" (since 2026-12-16, the four stacked full-width pack pill bars
    directly on the panel with no card surface and no "Colors" heading,
    followed by one rounded "Color mix" card holding the split-circle
    presets, the collapsible "Adjust the color mix" sliders with
    per-color on/off switches, and for Primary and Atmospheric since
    2026-11-25, the Light mode toggle), "2. Pick
    a mood" (the moods, then three picture options in Contour and Sunrise
    since 2026-11-24, then Shuffle; Play sat under it from 2026-11-25
    until the timeline under the image took its place on 2026-11-30),
    "3. Apply a filter" (None, Grain, Pixel and the filter's Strength),
    "4. Export" (Format and the Export button, Export video under it
    from 2026-11-25 until motion was hidden on 2026-12-01, and since
    2026-11-17 Share last). Each step's title folds
    the step open and shut, with a chevron at its right; every step is
    open when the page loads (owner, 2026-11-17 2:43 PM: "can we make the
    numbered sections expandable/collapsable/?"). The step titles are
    14px (owner, 2026-11-18: "make the numbered list text slightly
    larger"). Step 4 is one card like the other steps, with Format, Export,
    Export video while motion shows, and Share inside it as rows of the same height as Shuffle and the color
    sliders, inset and spaced like them (owner, 2026-11-18 2:23 PM: "these
    dont seem like they are one unit and the height o fthe dropdown is
    larger. make consistent with the rest of the components"). It replaces
    the 2:15 PM version, three rows 4px apart with no card (owner, 2:15 PM:
    "can you lessen the paddign here so these feel like one module"). His
    2:23 PM screenshot still showed the layout from before 2:15 PM. The
    open Format list is as wide as the card.
  - Color is the biggest piece of feedback: the pack's colors aren't
    represented properly. Build a simple control that changes the
    percentage of each pack color in the picture (a Meta Blue on/off
    toggle is asked for too). The picture must show those percentages,
    and the design stays the same. Contour shows more of the pack's
    colors, where light would naturally put them. By default Meta Blue
    is at least half of the picture and the pack's other colors share
    the rest evenly in 5% steps: Meta Blue 50% with White and Near-black
    at 25% each in Primary, 55% with 15% each in Bold, and 60% with 10%
    each in Elemental and Atmospheric (owner, 2026-11-24). From
    2026-11-09, 10:03 PM until then it was Meta Blue 50% and the other
    colors even (owner). Colors come first: every picture shows all of
    its pack's colors before the control goes into the panel (owner,
    2026-11-09, 10:01 PM). Meta Blue is never
    just a solid field behind the other colors: it carries light, with
    its own glow and gradients, and the other colors don't take all the
    attention (owner, 10:05 PM).
  - A history of recent backgrounds is wanted: build a first version and
    change it with the owner's feedback. It replaces the 2026-11-06 "no
    Back button" rule.
  - Type: a toggle that showed a sample headline over the preview was
    tried and removed by the owner on 2026-11-09. Don't bring it back
    unless the owner asks.
- Still in force from 2026-11-06 (owner): the filter's Strength slider
  keeps the key `density`; the engine's `intensity` input stays, at a
  fixed value, now that its slider is gone. With Pixel picked, the slider
  reads "Density": its low end gives bigger pixels and its high end
  smaller ones (owner, 2026-11-11: "for pixel strenght the slider is
  backwards bigger at the bottom. smaller at the top and relabel slider
  from strength to density"). Pixel's blocks take the pack color that
  covers most of each block, not a washed-out average, and come in three
  sizes on one grid: bigger where the picture is flat, smaller where the
  light or bands change. The design sets the sizes, so the color sliders
  never move them (owner, 2026-11-12, approving it side by side: "i like
  the right column"). A toggle named "Asymmetrical" under Density, shown
  only with Pixel, turns the three sizes on and off (owner, 2026-11-17
  11:43 AM: "also can we add in a button/toggle for asymmetrical pixel?",
  and 11:45 AM: "toggle on shows what we have currently, toggle off its
  just 1:1 square").   On, the default, draws the three sizes as before. Off
  makes every block one square cell of Density's size, on an even grid,
  and its colors follow the same rules. On 2026-12-14 the owner removed
  the grid lines between pixel blocks ("get rid of the pixel lines / like
  the grid lines / but keep the pixzel"), so blocks meet edge-to-edge with
  no dividing lines in either Asymmetrical on or off.
  The link has `asymmetrical=off` only while it is off, so old links and
  history rows open with it on. Grain's slider still reads "Strength". Mood and the options
  under it are picked from small pictures and Filter from icons, each with its name, not dropdowns
  (Format is a dropdown since 2026-11-17, below); the pictures are fixed
  renders from `scripts/light/panel-pictures.mjs`, not live, in the Atmospheric pack
  whichever pack is picked.   No free color pickers: Step 1 shows each pack
  as a full-width rounded pill bar of its exact hexes, and you pick a
  pack. Since 2026-12-16 the four pill bars stack in one column directly
  under "1. Pick a color pack" with no card surface and no "Colors"
  heading, in order Primary, Atmospheric, Elemental, Bold (while a plain
  link still opens on Bold), with Meta Blue leading on the left of every
  pill strip (`src/tool/panelPickers.tsx`, replacing the 2026-11-13 2×2
  grid). Every option's name
  shows under its picture or strip, and inside the Filter options. The
  Filter options are rectangles of equal width that fill their row
  (owner, 2026-11-11: "can we have these be rectangular so they split the
  space more evenly?"). A card's title has no value beside it, since the
  ring marks the pick.
- Format is a dropdown (owner, 2026-11-17 11:38 AM: "for sizes, lets
  change to a drop down and add in device sizes like iphone, android,
  ipad, etc etc. reference figma device size presets"). It lists 16:9,
  9:16, 1:1 and 4:5, exported at 4K as before, then Figma's device frames
  under Phone, Tablet and Desktop (`DEVICE_FRAMES` in
  `src/light/engine/frame.ts`). Each device option shows its name and
  Figma's frame size ("iPhone 16 · 393 × 852"); the closed dropdown shows
  the chosen format's name. Since 2026-11-17 12:16 PM (owner: "for
  resolutions can we add lil icons on the left that are a preview of each
  aspect ratio. also give the 16:9, 9:16, etc section a header") every
  option has a small rectangle on its left in its format's aspect ratio,
  the closed dropdown shows the chosen format's rectangle too, and the four
  ratios sit under the header "Aspect ratio". The dropdown is our own list
  (`src/tool/FormatPicker.tsx`), not a native select, since a native
  select can't show the icons. A device exports at the screen's pixels:
  phones at 3x Figma's frame, tablets and laptops at 2x, and the TV at 3x,
  which is 4K (3840 x 2160). The link names a device by its id
  (`format=iphone-16`), and old links (`format=16x9`) open as before. The
  preview draws every format with the format's exact aspect, so it
  matches the export also for devices whose shapes differ by under 1 %.
- Format has a custom size (stakeholders, 2026-11-23: "I think we should
  add device sizes as well for product teams. Maybe we add a custom size
  for those odd layouts?"; approved by the owner on 2026-11-24). The list
  ends with "Custom size" under the header "Custom". Picking it shows
  Width and Height fields in pixels under Format in the step 4 card, rows
  of the same height as the others, starting at the size of the frame
  shown. Each side is 64 to 3840 px in whole pixels, and the long side is
  at most 4 times the short side: at 5 to 1 Contour's rim gets a blot of
  light and Sunrise's colors meet through brown
  (`scripts/light/custom-sizes.mjs`). A field takes what is typed on
  Enter or when it loses focus, as the nearest side it can be; an empty
  field, or text that isn't a number, goes back to the side it had; the
  arrow keys move a side by a pixel, 10 with Shift. The closed dropdown
  reads "Custom size" with an icon in the size's shape, since the fields
  under it show the size. The link is `format=custom&size=1200x628`, and
  old links open as before. History rows and Share keep the size, the
  history waits while a field has focus so a typed size makes one entry,
  and the export file is named by the size
  (`sunset.merged-bold-1200x628-seed1.jpg`).
- Share sits under Export (owner, 2026-11-17 11:38 AM: "below export put
  another button called "Share" which just copies the link with a little
  toast that says link copied"). It copies the link to what the panel
  shows: the page's address with the state's query, built when Share is
  pressed. A toast then reads "Link copied" for about 2 seconds, or
  "Couldn't copy link" when the browser blocks copying.
- Contour and Sunrise have three picture options under the Mood tiles,
  with Shuffle under them (stakeholders, 2026-11-23: "Right now, to get
  different positions of Sunrise, Contour, and Rush, you have to press
  Shuffle and it feels like a slot machine"; owner, 2026-11-24: "we'll
  want to add in 3 options for shapes, not sure what those would be
  right now, so lets add in 3 others and keep shuffle for now.
  eventually we'll remove the shuffle button but just so we don't pull
  out any valuable shapes"). Their title reads "Shape" in Contour and
  "Position" in Sunrise; Rush has only Shuffle. Each option is a seed the
  tool already draws and, in Sunrise, a dragged line (`MOOD_CHOICES` in
  `src/tool/moodChoices.ts`); a Contour option clears a dragged line. An
  option's ring shows while the picture has its seed and line, so Shuffle
  or a drag takes the ring away, and a link with that seed and line opens
  with it. There is no new link parameter. The options are placeholders
  until the stakeholders give the final three: Contour's Bend (seed 12),
  Horizon (seed 8) and Wash (seed 27), each with one lit edge at 16:9,
  and Sunrise's Rise (seed 5, lit from the bottom), Corner (seed 4, a
  line from the bottom left corner to the top right) and Side (seed 11, a
  line from the right edge to the left). They follow the Contour presets
  tried and rolled back on 2026-11-17: ten tiles of Figma crops of the
  Meta symbol and the rounded square in place of Shuffle, which the owner
  found boxy and blurred next to the seed layouts ("this looks very
  rectangular, and the shapes all look blurry compared to what we had").
  Keep Shuffle until the owner asks to remove it.
- Motion: a timeline and a path (owner, 2026-11-30: "for motion i think
  we need a timeline and path", and "we can keep the path that was drawn
  for the bg"). They replace the Play row under Shuffle that the owner
  chose on 2026-11-25 with Export video, after watching clips of the line
  growing (`scripts/light/motion.mjs` and `prototypes/motion/README.md`
  on branch agent/motion-clips; "in the tool how do i play with
  motion?"). The path is the line drawn on the background, the drag line
  that sets the light. While none is drawn it is the mood's default line,
  from the seed's own light along the seed's own way (Sunrise up its sky
  past the far corner, Contour straight out from its edge, Rush along its
  own run). Contour's line starts at the light and runs at right angles
  to the edge, to the side its glow is on and away from the dark side,
  0.6 of the short side long, so the light rises from the edge instead
  of sliding along it (owner, 2026-12-06 9:41 AM, of the line he calls
  the tangent: "i feel like the tangent line should be more like this so
  it feels like its rising than parallel across the surface if that
  makes sense?"). A longer line lit the far sky of a tall frame in a
  second color. A wash keeps its line along the edge, toward the side
  with more of the frame: it lights both sides of its edge, and a line
  out from it lit one side and darkened the other. With the line kept at
  the end of the timeline, some seeds light less of the edge than their
  still with no line drawn (seeds 1 and 3 in
  `artifacts/motion-work/contour-rising.jpg`). The timeline and Export video
  both grow the light's line along the path from 5% of it to the whole
  path in 4 s, eased in and out (cubic-bezier 0.42, 0, 0.58, 1), then
  hold the whole path for 1 s: 5 s in all. The line keeps the path's
  start and exact direction, not rounded to the 0.001 steps. A pre-pass
  draws the light at 49 lengths, 160 px wide and without the color stage,
  and times the line so the picture changes along the ease: in Sunrise
  the line grows fast at first, since the picture changes only once its
  end is past about 0.6 of the frame from the light (`src/tool/motion.ts`,
  `src/tool/motionPace.ts`, `src/tool/motionTimeline.ts`).
  - Motion is hidden since 2026-12-14 (owner: "remove
    timeline/animation"): the timeline bar, the motion path overlay, the
    pre-pass, and Export video are hidden via `SHOW_MOTION = false` in
    `src/tool/motion.ts`, and the Share toast sits back between the
    preview and the history. Do not show them again unless the owner asks.
    (Motion had been hidden on 2026-12-01 and turned back on 2026-12-06;
    the points below describe motion when `SHOW_MOTION` is true.)
  - The timeline is one row directly under the image, above the history,
    across the preview's width within the stage's 32 px margin, whatever
    the image's shape (`src/tool/Timeline.tsx`, `src/styles/timeline.css`;
    owner, 2026-12-03 4:38 PM: "it bothers me the timeline doesnt expand
    the window width. feels kinda clunky to have the duration and play
    button flanking"). At its left is the play and pause button alone, a
    28 px square with the track's background and radius, and the track,
    drawn like DialKit's sliders, fills the rest of the row; its playhead
    can be pressed or dragged. There is no time readout (owner,
    2026-12-06 9:40 AM: "i think just play pause button"); the track gives
    screen readers the time as its value ("1.2 s"). Before that, the play
    button and the time ("1.2 s / 5.0 s") were one box (owner, 2026-12-03
    about 4:55 PM: "single row but make the play and timecode feel more
    like one component. right now it looks like its too separate"), and a
    layout with the track on a row of its own above them was shown on
    2026-12-03 and not picked. The playhead starts at the end, which is
    the picture as drawn. Play at the end starts from 0 s, Pause keeps the
    time and Play goes on from it, and playing stops at the end. Dragging
    the playhead shows that moment, in the preview's fast frames while it
    moves and a settled frame after the release. The arrow keys move it
    0.1 s (1 s with Shift), Home and End go to the start and the end, and
    Space plays and pauses. Using the timeline hides the drag hint.
  - While the playhead plays, is dragged or stands before the end, the
    preview draws the path as it draws a dragged line, a dot at its
    start and an arrowhead at its end, with a ring where the light's line
    ends at that moment. At the end the path hides.
  - A new drag on the preview sets a new path and puts the playhead at
    the end. Any other change to what the link holds (the pack, the mix,
    the seed or Shuffle, a mood option, the filter, the format, a step
    through the history) also puts it at the end, and the path stays
    where the tool keeps the line: a new mood still clears a dragged
    line, as before, so the path is then that mood's default line. The
    image export and Export video pause the playhead where it is.
  - Using the timeline with no line drawn keeps the default line as the
    line, as if it had been dragged, so the end of the timeline is the
    picture that Export, Export video and Share give. The link has no new
    parameter, and the playhead isn't saved.
  - The pre-pass for a path runs when the timeline is first used, when
    the pointer or the focus comes to the timeline, and half a second
    after the preview settles, so it is mostly done before the first use
    (about 0.3 to 0.8 s, and at once for a path the tool has had). Until
    it is, Play holds at 0 s and a dragged playhead moves the line evenly
    along the ease.
  - The Share toast sits just above the image's bottom edge since
    2026-11-30, as the timeline takes the place under the image.
  - Export video is a row under Export. It renders the timeline's motion
    along the path offscreen, 30 fps: 4 s of growth, then 1 s of the full
    line, 150 frames, each frame the timeline's moment at its time, at 2x
    like the image export, in the export's shape with its long side at
    1920 px. 4K would take about three times as long, and
    H.264 can't hold 1:1 or 4:5 at 4K below level 6. It encodes H.264
    with the browser's VideoEncoder, at constant quality (quantizer 10)
    where the encoder takes it, writes an MP4 with mediabunny (MPL-2.0),
    and downloads it under the image export's name with .mp4. While it
    runs the row is a bar reading "Exporting…" and the percent, with
    Cancel beside it; a failure reads "Couldn't export video" for 3
    seconds. On an M4 Pro a 1080p clip takes 7 to 14 s and is 2 to 5 MB
    (10 MB with Grain). Long dark gradients show faint steps once their
    contrast is raised, since 8-bit H.264 smooths away their dither.
  - Reveal smoothness (owner, 2026-12-06: "animation needs a lot of love.
    reveal is super jittery"): while drawing a motion frame before the
    end of the path, the color stage anchors its color placement and
    orientation to the full-path end frame (`anchorDrag` in
    `src/tool/toolScene.ts`, `src/light/color/stage.ts`,
    `src/light/color/stageCarry.ts`), and `motionPace.ts` uses monotone
    cubic Hermite interpolation between pre-pass knots so speed changes
    smoothly instead of stepping.
  - Timeline redesign (owner, 2026-12-09, 2026-12-10 and 2026-12-11:
    "make the timeline look more like a timeline instead of slider",
    inline duration box rather than a dropdown, no keyframe handles so
    changing duration rescales the timeline, and "remove loop control
    and dont need this black styling of the timeline"): a compact 36 px
    row matching DialKit's dark controls (no outer card border or black
    recessed trough) with Play/Pause on the left, a single horizontal
    ruler track with whole-second labels, sub-second ticks, and a
    vertical playhead needle in the center, and an inline numeric
    duration box on the right (`5 s` by default, `1`–`30 s`). Changing
    duration updates the ruler timescale, playback, and Export video
    (`round(duration * 30)` frames, keeping the 80% growth / 20% hold
    ratio: `4 s` + `1 s` at `5 s`).
  - `scripts/light/motion-check.mjs` drives the timeline and Export video
    in Chrome and checks them; it needs `SHOW_MOTION` on.
- Step 1 layout and Color mix selector (owner, 2026-12-15 and 2026-12-16,
  matching `thisistoga/mbs_bgtool-TC`): directly under "1. Pick a color
  pack", the four color packs sit on the panel with no card surface and
  no "Colors" heading, stacked in one column (Primary, Atmospheric,
  Elemental, Bold) as full-width rounded pill bars (`border-radius:
  999px`, 20 px tall) with centered names below each pill and a 1 px
  white outer selection ring at 5 px offset. Meta Blue leads on the left
  of every pill strip, followed by the pack's remaining colors in hue
  order (`PackPicker` in `src/tool/panelPickers.tsx`), while `HUE_ORDER`,
  rendering, and sliders stay unchanged. Below the four pack pills sits
  one rounded "Color mix" card (`card: 'mix'`, `#212225`, 17 px radius)
  containing a centered "Color mix" header with the right-aligned `(i)`
  info icon (`InfoTip`), premade mixes as 3-to-a-row split circles
  (`src/tool/colorPairs.ts`, `PairPicker` in `src/tool/panelPickers.tsx`,
  `.tool-tiles[data-kind='dot']` in `src/styles/tool.css`): Primary (All
  colors, Blue & White, Blue & Black, White & Black), Atmospheric (All
  colors, Blue & Ice, Steel & Ice, Blue & Steel), Bold (Blue & Cyan,
  Yellow & Orange, Blue & Yellow, Blue, Cyan & Yellow), and Elemental
  (Blue & Lime, Forest & Lime, Blue & Plum, Sand & Blue, Sand, Blue &
  Lime, Sand, Blue & Plum, Sand, Lime, Blue & Plum). Each circle uses
  our current Saffron pack hexes in hue order and sets its mix on 5%
  steps with no new URL parameter (stored in `mix=`). A plain `/` link
  opens on Bold's first mix (`Blue & Cyan`, `openingState` in
  `src/tool/state.ts`), and picking a pack switches to that pack's first
  mix (`startMix`), while links that already name `pack=` without `mix=`
  still open on the pack's default mix. Under the circles sits the
  collapsible "Adjust the color mix" row (`src/tool/Refine.tsx`, shut on
  load) revealing the 5% color sliders with a per-color on/off switch at
  the right of each row (`src/tool/MixControl.tsx`), keeping at least 2
  colors on and max 90% per color (no 1-color 100% mode). At the bottom
  of the card for Primary and Atmospheric sits the Light mode toggle; in
  Light mode, mixes that include the disabled ground color (White or
  Ice, plus Primary's All colors) stay in place greyed out and disabled,
  and White/Ice's slider stays disabled in place without layout shift.
- Brief: `docs/light/BRIEF.md`. Roadmap: `docs/light/ROADMAP.md`.

## MCP server (owner, 2026-12-03)

- The owner asked "how do we make an mcp for this?" and picked the
  hosted version that returns share links, for teammates without the
  repo. `/api/mcp` (`src/app/api/mcp/route.ts`, `src/mcp/`) serves MCP
  over Streamable HTTP with `mcp-handler`, in production too, unlike the
  other API routes.
- Its tools return links, not images: Vercel's functions have no GPU and
  the engine is WebGL, so the browser draws the picture and Export
  downloads it. `list_background_options` lists the moods and their
  options, the packs with their hexes and default mixes, the formats and
  the filters. `make_background_link` takes the panel's settings, or a
  link to change, and `read_background_link` lists what a link shows.
- `makeLink` sets the state the way the panel does: mixes on 5% steps,
  at most 90% per color and at least two colors on, a new pack keeps
  Meta Blue's share (`mixForPack`), a new mood drops the line, and light
  mode sets White or Ice to 0%. Leaving out seed and option gives a
  random seed, like Shuffle. The link is the query `toQuery` writes, as
  Share does, on the host the request came to, and the reply lists
  anything it changed from the request.
- Production (mbs-bgtool.vercel.app) deploys from the `awe` branch.
  Pushes to `staging` make preview deployments behind the Vercel login,
  which MCP clients can't get through (GitHub's deployment records,
  2026-12-03).
- Upgraded on 2026-12-06 to serve `/mcp` (`src/app/mcp/route.ts`, with
  `/api/mcp` kept as an alias) with typed input and output schemas for
  three tools: `get_background_options`, `preview_backgrounds`, and
  `export_background`.
  - Share URLs are parsed locally with strict origin checking
    (`readShareUrl`), revisions report `changedSettings` via
    `diffStates`, and invalid packs or mood/filter-specific controls
    return actionable errors with valid alternatives.
  - Headless Chromium (`src/mcp/renderer.ts` loading
    `src/app/mcp/render/page.tsx`) reuses `parseQuery`, `toolScene`,
    `LightRenderer`, and `exportPreset` (local Chrome Metal GPU on macOS,
    `@sparticuz/chromium` with SwiftShader WebGL2 on Vercel/Linux). If
    the runtime blocks rendering, `preview_backgrounds` reports the
    blocked dependency while keeping Share-link generation working.
  - `preview_backgrounds` supports `vary` / explicit `variants` and
    `artDirection` (WCAG contrast checks in the requested region via
    `src/mcp/artDirection.ts` and optional preview-only headline text
    drawn with `OptimisticVF.ttf`, never added to Share URLs, the web
    editor UI, or exported JPEGs).
  - `export_background` uploads clean full-resolution JPEGs to Vercel
    Blob (`@vercel/blob` when `BLOB_READ_WRITE_TOKEN` or `BLOB_STORE_ID`
    is set; `.mcp-exports/` + `/api/mcp/download/[file]` locally).
  - `scripts/mcp/verify.mjs` (`npm run mcp:verify`) runs the end-to-end
    MCP client sequence and compares exported JPEGs with browser editor
    exports.
- Opening `/mcp` or `/api/mcp` in a browser (`Accept: text/html`,
  without `text/event-stream` or `application/json`) shows a dark setup
  page with the `/mcp` endpoint URL, Cursor setup JSON, Copy buttons,
  and the three tools (`src/mcp/landingPage.ts`, owner 2026-12-06),
  while non-HTML `GET` and all `POST` requests still go to `mcp-handler`.

## This is a RASTER tool (owner directive)

- This is a raster graphics background creator. There is no need for
  vector/SVG output, vector-crisp purity, or designs constrained to
  vector-friendly primitives — do not bake that in.
- Per-pixel and per-cell raster effects (dithers, grain, halftones,
  pixel textures) are the native medium and are preferred.

## Plain language only (owner directive)

- No poetic or marketing phrasing anywhere: chat replies, commit
  messages, comments, docs, UI copy. Say what the code does in plain
  words ("old saves get the new colors when the page loads", not
  "sessions self-heal").

## No status badges or explanatory chrome (owner directive)

- Never add passive UI labels, status badges, or explanatory meta text
  ("Custom mix", "Generic previews", "Relative weight", and the like).
  If it isn't a control or a value the user acts on, leave it out.
- One exception, asked for by the owner on 2026-11-04: the hint "Drag to
  reposition the gradient" in the middle of the preview, shown until the
  first drag (`src/tool/Preview.tsx`, `src/tool/Tool.tsx`). Keep it. Since
  2026-11-06 it shows on every page load, not once per browser (owner).
  Since 2026-11-09 using any control in the panel (pressing or clicking
  it, or a key that changes it) also hides it (owner).
- A second exception, asked for by the owner on 2026-11-09: the numbered
  step titles in the panel ("1. Pick a color pack" and the others).
- A third exception, asked for by the owner on 2026-11-12: an "i in a
  circle" at the right of the Color mix card's title (moved from the old
  Colors header on 2026-12-16 when the pack pills moved outside the card),
  with a hover tooltip that links to documentation. Until the owner gives
  the URL (`COLORS_DOC_URL` in `src/tool/panelPickers.tsx`), the tooltip
  only reads "documentation link here" (owner: "just a "documentation link
  here""), and that text becomes the link once the URL is set.
- A fourth exception, asked for by the owner on 2026-11-17: the toast
  after Share, which reads "Link copied" for about 2 seconds (owner: "a
  little toast that says link copied"), or "Couldn't copy link" when the
  browser blocks copying (`src/tool/Tool.tsx`, `src/tool/share.ts`).
