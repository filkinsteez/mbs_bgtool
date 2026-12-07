const TOOLS = [
  {
    name: 'get_background_options',
    description: 'Lists the approved color packs, moods, filters, and output sizes.',
  },
  {
    name: 'preview_backgrounds',
    description:
      'Generates labeled preview thumbnails, Share links, revision diffs, and contrast checks for a text region.',
  },
  {
    name: 'export_background',
    description:
      'Renders the selected Share link at full export resolution and returns a clean JPEG download link.',
  },
] as const

const SAFE_HTTP_ORIGIN = /^https?:\/\/[^/\s"'<>]+$/i

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function normalizeOrigin(origin: string): string {
  return origin.trim().replace(/\/+$/, '')
}

/**
 * Returns true only for browser GET requests asking for HTML (not SSE streams,
 * JSON-RPC clients, or bare curl requests with no Accept header / wildcard only).
 */
export function wantsHtmlLandingPage(request: Request): boolean {
  if (request.method !== 'GET') return false
  const accept = (request.headers.get('accept') ?? '').toLowerCase()
  const htmlIndex = accept.indexOf('text/html')
  if (htmlIndex < 0) return false
  if (accept.includes('text/event-stream')) return false
  const jsonIndex = accept.indexOf('application/json')
  if (jsonIndex >= 0 && jsonIndex < htmlIndex) return false
  return true
}

/**
 * Renders the self-contained dark HTML landing page shown when someone opens
 * /mcp (or /api/mcp) in a web browser.
 */
export function renderMcpLandingHtml(origin: string): string {
  const cleanOrigin = normalizeOrigin(origin)
  const endpointUrl = `${cleanOrigin}/mcp`
  const homeHref = SAFE_HTTP_ORIGIN.test(cleanOrigin) ? `${cleanOrigin}/` : '/'
  const cursorConfig = JSON.stringify(
    {
      mcpServers: {
        'mbs-backgrounds': {
          url: endpointUrl,
        },
      },
    },
    null,
    2,
  )

  const escapedEndpointUrl = escapeHtml(endpointUrl)
  const escapedCursorConfig = escapeHtml(cursorConfig)
  const escapedHomeHref = escapeHtml(homeHref)

  const toolRows = TOOLS.map(
    (tool) => `          <li class="tool-row">
            <code class="tool-name">${escapeHtml(tool.name)}</code>
            <p class="tool-desc">${escapeHtml(tool.description)}</p>
          </li>`,
  ).join('\n')

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>MBS Background Tool — MCP Server</title>
  <style>
    :root {
      color-scheme: dark;
      --chrome-0: #0d0e10;
      --chrome-1: #15161a;
      --chrome-2: #1c1e23;
      --chrome-hover: #24272d;
      --line: #353942;
      --line-subtle: #262930;
      --line-strong: #626772;
      --text: #f2f0eb;
      --text-dim: #a1a3aa;
      --text-faint: #858891;
      --accent: #0064e0;
      --accent-hover: #1474eb;
      --accent-active: #0054bd;
      --radius-md: 6px;
      --radius-lg: 10px;
      --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif;
      --font-mono: ui-monospace, "SFMono-Regular", Menlo, Monaco, Consolas, monospace;
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    html,
    body {
      min-height: 100%;
    }

    body {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100dvh;
      padding: 40px 24px;
      background: var(--chrome-0);
      color: var(--text);
      font-family: var(--font-sans);
      font-size: 13px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }

    ::selection {
      background: var(--text);
      color: var(--chrome-0);
    }

    .page {
      width: 100%;
      max-width: 640px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .header {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 4px;
    }

    h1 {
      font-size: 20px;
      font-weight: 600;
      line-height: 1.3;
      letter-spacing: -0.015em;
      color: var(--text);
    }

    .lead {
      font-size: 14px;
      line-height: 1.55;
      color: var(--text-dim);
    }

    .card {
      background: var(--chrome-1);
      border: 1px solid var(--line);
      border-radius: var(--radius-lg);
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }

    .card-title-group {
      display: flex;
      align-items: baseline;
      gap: 8px;
      min-width: 0;
      flex-wrap: wrap;
    }

    h2 {
      font-size: 13px;
      font-weight: 600;
      line-height: 1.35;
      color: var(--text);
    }

    .path-hint {
      font-family: var(--font-mono);
      font-size: 12px;
      color: var(--text-faint);
    }

    .endpoint-row {
      display: flex;
      align-items: stretch;
      gap: 8px;
    }

    .endpoint-box {
      flex: 1;
      min-width: 0;
      display: flex;
      align-items: center;
      min-height: 36px;
      padding: 8px 12px;
      background: var(--chrome-2);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      overflow-x: auto;
    }

    .endpoint-box code {
      font-family: var(--font-mono);
      font-size: 13px;
      line-height: 1.4;
      color: var(--text);
      white-space: nowrap;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      height: 36px;
      padding: 0 14px;
      border-radius: var(--radius-md);
      font-family: inherit;
      font-size: 13px;
      font-weight: 500;
      line-height: 1;
      text-decoration: none;
      white-space: nowrap;
      cursor: pointer;
      transition: background-color 120ms ease, border-color 120ms ease, color 120ms ease;
    }

    .btn:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }

    .btn-primary {
      min-width: 96px;
      background: var(--accent);
      border: 1px solid var(--accent);
      color: #ffffff;
    }

    .btn-primary:hover {
      background: var(--accent-hover);
      border-color: var(--accent-hover);
    }

    .btn-primary:active {
      background: var(--accent-active);
      border-color: var(--accent-active);
    }

    .btn-secondary {
      background: var(--chrome-2);
      border: 1px solid var(--line);
      color: var(--text);
    }

    .btn-secondary:hover {
      background: var(--chrome-hover);
      border-color: var(--line-strong);
    }

    .btn-secondary[data-copied="true"] {
      border-color: var(--accent);
    }

    .btn-sm {
      height: 28px;
      min-width: 88px;
      padding: 0 10px;
      font-size: 12px;
    }

    .code-block {
      margin: 0;
      padding: 12px 14px;
      background: var(--chrome-0);
      border: 1px solid var(--line);
      border-radius: var(--radius-md);
      overflow-x: auto;
    }

    .code-block code {
      font-family: var(--font-mono);
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--text);
      white-space: pre;
    }

    .tools-list {
      list-style: none;
      display: flex;
      flex-direction: column;
    }

    .tool-row {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 11px 0;
      border-top: 1px solid var(--line-subtle);
    }

    .tool-row:first-child {
      padding-top: 2px;
      border-top: none;
    }

    .tool-row:last-child {
      padding-bottom: 2px;
    }

    .tool-name {
      font-family: var(--font-mono);
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text);
    }

    .tool-desc {
      font-size: 13px;
      line-height: 1.45;
      color: var(--text-dim);
    }

    .footer {
      display: flex;
      align-items: center;
      padding-top: 4px;
    }

    .arrow-icon {
      width: 14px;
      height: 14px;
      flex: none;
      stroke: currentColor;
      fill: none;
      stroke-width: 1.5;
      stroke-linecap: round;
      stroke-linejoin: round;
    }

    @media (max-width: 520px) {
      body {
        justify-content: flex-start;
        padding: 24px 16px 32px;
      }

      .card {
        padding: 14px;
      }

      .endpoint-row {
        flex-direction: column;
      }

      .btn-primary {
        width: 100%;
      }

      .footer .btn {
        width: 100%;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .btn {
        transition: none;
      }
    }
  </style>
</head>
<body>
  <main class="page">
    <header class="header">
      <h1>MBS Background Tool — MCP Server</h1>
      <p class="lead">Add this URL to an MCP-compatible client (such as Cursor or Claude) to generate background previews, check typography contrast, and export 4K JPEGs.</p>
    </header>

    <section class="card" aria-labelledby="endpoint-heading">
      <div class="card-head">
        <h2 id="endpoint-heading">Endpoint URL</h2>
      </div>
      <div class="endpoint-row">
        <div class="endpoint-box"><code id="mcp-url">${escapedEndpointUrl}</code></div>
        <button type="button" class="btn btn-primary" data-copy-target="mcp-url" data-label="Copy URL">Copy URL</button>
      </div>
    </section>

    <section class="card" aria-labelledby="cursor-heading">
      <div class="card-head">
        <div class="card-title-group">
          <h2 id="cursor-heading">Cursor setup</h2>
          <code class="path-hint">~/.cursor/mcp.json</code>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-copy-target="cursor-config" data-label="Copy JSON">Copy JSON</button>
      </div>
      <pre class="code-block"><code id="cursor-config">${escapedCursorConfig}</code></pre>
    </section>

    <section class="card" aria-labelledby="tools-heading">
      <div class="card-head">
        <h2 id="tools-heading">Available tools</h2>
      </div>
      <ul class="tools-list">
${toolRows}
      </ul>
    </section>

    <footer class="footer">
      <a class="btn btn-secondary" href="${escapedHomeHref}">
        <span>Open the background tool</span>
        <svg class="arrow-icon" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3.5 8h9M8.5 4l4 4-4 4"></path>
        </svg>
      </a>
    </footer>
  </main>

  <script>
    (function () {
      var timers = new WeakMap();

      function fallbackCopy(text) {
        var area = document.createElement('textarea');
        area.value = text;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        area.style.pointerEvents = 'none';
        document.body.appendChild(area);
        area.select();
        var ok = false;
        try {
          ok = document.execCommand('copy');
        } catch (e) {
          ok = false;
        }
        document.body.removeChild(area);
        return ok;
      }

      function copyText(text) {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          return navigator.clipboard.writeText(text).then(
            function () { return true; },
            function () { return fallbackCopy(text); }
          );
        }
        return Promise.resolve(fallbackCopy(text));
      }

      function setButtonFeedback(button, ok) {
        var prior = timers.get(button);
        if (prior) clearTimeout(prior);
        var original = button.getAttribute('data-label') || button.textContent;
        button.textContent = ok ? 'Copied' : 'Copy failed';
        button.setAttribute('data-copied', ok ? 'true' : 'false');
        var timer = setTimeout(function () {
          button.textContent = original;
          button.removeAttribute('data-copied');
          timers.delete(button);
        }, 1800);
        timers.set(button, timer);
      }

      var buttons = document.querySelectorAll('[data-copy-target]');
      for (var i = 0; i < buttons.length; i++) {
        (function (button) {
          button.addEventListener('click', function () {
            var targetId = button.getAttribute('data-copy-target');
            var target = targetId ? document.getElementById(targetId) : null;
            var text = target ? (target.textContent || '') : '';
            copyText(text).then(function (ok) {
              setButtonFeedback(button, ok);
            });
          });
        })(buttons[i]);
      }
    })();
  </script>
</body>
</html>
`
}
