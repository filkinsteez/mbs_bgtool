# MBS Background Tool

Makes raster background images for Meta marketing teams to use in place of the Meta gradient. Every image is light: Sunset (sky, horizon, bands of color) or Contour (one light and the edge it catches), in one of three brand color packs, exported as a PNG at a preset size with the seed in the file name. Warp Speed and the Grain, ASCII and Pixel filters come later.

## Run it

```bash
npm run dev     # http://localhost:3000
npm test        # vitest
npm run lint    # eslint
```

`/lab` is a development-only page that shows each reference image next to its render, with the preset's parameters.

## MCP server

The app serves a Streamable HTTP MCP server at `/mcp` (with `/api/mcp` kept as an alias). Its tools are `get_background_options`, `preview_backgrounds` (labeled thumbnails, revision diffs, Share URLs, typography region contrast checks, and preview-only headline overlays), and `export_background` (full-resolution clean JPEG upload to Vercel Blob or local dev download).

Run locally:

```bash
npm run dev          # serves http://localhost:3000 and http://localhost:3000/mcp
npm run build && npm run mcp:verify   # end-to-end MCP client verification against built server
```

Connect an MCP client (for example `~/.cursor/mcp.json`):

```json
{ "mcpServers": { "mbs-backgrounds": { "url": "http://localhost:3000/mcp" } } }
```

For production on Vercel (`https://mbs-bgtool.vercel.app/mcp`), connect a Vercel Blob store (`BLOB_READ_WRITE_TOKEN`) for downloadable export JPEGs, set `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` if the `@sparticuz/chromium` function bundle exceeds 250 MB, and set `VERCEL_AUTOMATION_BYPASS_SECRET` if testing protected preview deployments.

## Where things are

- `src/light/`: the light engine (color math and packs, WebGL2 renderer and passes, recipes, presets)
- `scripts/light/`: render, compare and fit scripts for visual audits
- `docs/light/`: brief, roadmap and research
- `public/references/awe/`: reference target images and `manifest.json`
- `docs/references/awe/`: one notes file per reference
- `prototypes/`: CPU light-model prototypes
- `docs/archive/`: docs from the app before the 2026-11-02 rebuild

## Docs

- [Roadmap](docs/light/ROADMAP.md)
- [Brief](docs/light/BRIEF.md)
- [Index of all light docs](docs/light/README.md)
