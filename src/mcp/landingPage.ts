import { getPublicOrigin } from 'mcp-handler'

export const MCP_PATH = '/mcp'

const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char])
}

/** True for browser page visits, false for MCP clients asking for JSON or an event stream. */
export function isBrowserHtmlRequest(request: Request): boolean {
  const accept = (request.headers.get('accept') ?? '').toLowerCase()
  return accept.includes('text/html') && !accept.includes('text/event-stream')
}

function mcpPathOf(request: Request): string {
  try {
    const pathname = new URL(request.url).pathname.replace(/\/+$/, '')
    if (pathname === '/api/mcp' || pathname === '/mcp') return pathname
  } catch {
    // Fall back to the canonical path when request.url is not a full URL.
  }
  return MCP_PATH
}

/** The public MCP URL (`/mcp` or `/api/mcp`) for this request, using the same forwarded-host rules as the MCP tools. */
export function mcpEndpointUrl(request: Request): string {
  const origin = getPublicOrigin(request).replace(/\/+$/, '')
  return `${origin}${mcpPathOf(request)}`
}

/** Self-contained setup page shown when someone opens `/mcp` or `/api/mcp` in a browser. */
export function renderLandingPage(mcpUrl: string): string {
  const escapedUrl = escapeHtml(mcpUrl)
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="color-scheme" content="dark" />
  <title>MBS Background Tool</title>
  <style>
    :root {
      color-scheme: dark;
      --chrome-0: #0d0e10;
      --chrome-1: #15161a;
      --chrome-2: #1c1e23;
      --text: #f2f0eb;
      --text-dim: #a1a3aa;
      --dial-surface: rgba(255, 255, 255, 0.08);
      --dial-surface-hover: rgba(255, 255, 255, 0.14);
      --dial-surface-active: rgba(255, 255, 255, 0.18);
      --dial-border: rgba(255, 255, 255, 0.1);
      --dial-border-hover: rgba(255, 255, 255, 0.16);
      --dial-radius: 8px;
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
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px;
      background: var(--chrome-0);
      color: var(--text);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Segoe UI', sans-serif;
      font-size: 14px;
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
    }

    ::selection {
      background: var(--text);
      color: var(--chrome-0);
    }

    .card {
      width: 100%;
      max-width: 520px;
      padding: 28px;
      background: var(--chrome-1);
      border: 1px solid var(--dial-border);
      border-radius: 12px;
    }

    h1 {
      font-size: 18px;
      font-weight: 600;
      letter-spacing: -0.015em;
      line-height: 1.3;
      color: var(--text);
    }

    .lead {
      margin-top: 8px;
      font-size: 14px;
      line-height: 1.5;
      color: var(--text-dim);
    }

    .address-row {
      margin-top: 20px;
      display: flex;
      align-items: stretch;
      gap: 8px;
    }

    .address-box {
      flex: 1;
      min-width: 0;
      min-height: 40px;
      display: flex;
      align-items: center;
      padding: 0 12px;
      background: var(--chrome-0);
      border: 1px solid var(--dial-border);
      border-radius: var(--dial-radius);
      overflow-x: auto;
      scrollbar-width: thin;
    }

    .address-box code {
      font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
      font-size: 13px;
      line-height: 1.4;
      color: rgba(255, 255, 255, 0.92);
      white-space: nowrap;
      user-select: all;
      -webkit-user-select: all;
    }

    .copy-button {
      flex: none;
      min-width: 82px;
      height: 40px;
      padding: 0 14px;
      border: 1px solid var(--dial-border);
      border-radius: var(--dial-radius);
      background: var(--dial-surface);
      color: var(--text);
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
      outline: 2px solid transparent;
      outline-offset: 2px;
      transition: background 120ms ease, border-color 120ms ease;
    }

    .copy-button:hover {
      background: var(--dial-surface-hover);
      border-color: var(--dial-border-hover);
    }

    .copy-button:active,
    .copy-button[data-copied='true'] {
      background: var(--dial-surface-active);
      border-color: var(--dial-border-hover);
    }

    .copy-button:focus-visible {
      outline-color: var(--text);
    }

    .footer {
      margin-top: 20px;
      padding-top: 16px;
      border-top: 1px solid rgba(255, 255, 255, 0.06);
    }

    .tool-link {
      display: inline-block;
      border-radius: 4px;
      color: var(--text-dim);
      font-size: 13px;
      font-weight: 500;
      text-decoration: underline;
      text-decoration-color: rgba(255, 255, 255, 0.24);
      text-underline-offset: 3px;
      outline: 2px solid transparent;
      outline-offset: 3px;
      transition: color 120ms ease, text-decoration-color 120ms ease;
    }

    .tool-link:hover {
      color: var(--text);
      text-decoration-color: currentColor;
    }

    .tool-link:focus-visible {
      color: var(--text);
      outline-color: var(--text);
    }

    .sr-only {
      position: absolute;
      width: 1px;
      height: 1px;
      padding: 0;
      margin: -1px;
      overflow: hidden;
      clip: rect(0, 0, 0, 0);
      white-space: nowrap;
      border: 0;
    }

    @media (max-width: 480px) {
      body {
        padding: 16px;
      }

      .card {
        padding: 20px;
      }

      .address-row {
        flex-direction: column;
      }

      .copy-button {
        width: 100%;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      .copy-button,
      .tool-link {
        transition: none;
      }
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>MBS Background Tool</h1>
    <p class="lead">Copy and paste this address into your agent to get started.</p>
    <div class="address-row">
      <div class="address-box"><code id="mcp-url">${escapedUrl}</code></div>
      <button type="button" id="copy-button" class="copy-button">Copy</button>
    </div>
    <span id="copy-status" class="sr-only" role="status" aria-live="polite"></span>
    <div class="footer">
      <a class="tool-link" href="/">Open the background tool</a>
    </div>
  </main>
  <script>
    (function () {
      var button = document.getElementById('copy-button');
      var urlEl = document.getElementById('mcp-url');
      var statusEl = document.getElementById('copy-status');
      if (!button || !urlEl) return;

      var timer = null;

      function fallbackCopy(text) {
        var field = document.createElement('textarea');
        field.value = text;
        field.readOnly = true;
        field.style.position = 'fixed';
        field.style.top = '0';
        field.style.left = '0';
        field.style.opacity = '0';
        field.style.pointerEvents = 'none';
        var focused = document.activeElement;
        document.body.appendChild(field);
        var ok = false;
        try {
          field.focus();
          field.select();
          ok = document.execCommand('copy');
        } catch (e) {
          ok = false;
        } finally {
          document.body.removeChild(field);
          if (focused && typeof focused.focus === 'function') {
            try {
              focused.focus({ preventScroll: true });
            } catch (e) {
              focused.focus();
            }
          }
        }
        return ok;
      }

      function selectUrl() {
        if (!window.getSelection || !document.createRange) return;
        var range = document.createRange();
        range.selectNodeContents(urlEl);
        var selection = window.getSelection();
        if (!selection) return;
        selection.removeAllRanges();
        selection.addRange(range);
      }

      function setFeedback(label, copied) {
        clearTimeout(timer);
        button.textContent = label;
        if (copied) {
          button.setAttribute('data-copied', 'true');
        } else {
          button.removeAttribute('data-copied');
        }
        if (statusEl) statusEl.textContent = label;
        timer = setTimeout(function () {
          button.textContent = 'Copy';
          button.removeAttribute('data-copied');
          if (statusEl) statusEl.textContent = '';
        }, 1800);
      }

      button.addEventListener('click', function () {
        var text = urlEl.textContent || '';
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(text).then(
            function () {
              setFeedback('Copied', true);
            },
            function () {
              if (fallbackCopy(text)) {
                setFeedback('Copied', true);
              } else {
                selectUrl();
                setFeedback("Couldn't copy", false);
              }
            }
          );
          return;
        }
        if (fallbackCopy(text)) {
          setFeedback('Copied', true);
        } else {
          selectUrl();
          setFeedback("Couldn't copy", false);
        }
      });
    })();
  </script>
</body>
</html>`
}

export function landingPageResponse(request: Request): Response {
  return new Response(renderLandingPage(mcpEndpointUrl(request)), {
    status: 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      vary: 'Accept',
    },
  })
}
