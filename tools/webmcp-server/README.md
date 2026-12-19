# openDAW WebMCP server

A stdio MCP server that lets an agent compose in openDAW and get audio files back without a visible tab. It loads the
studio in headless Chromium, exposes the page's WebMCP tools (`packages/app/studio/src/webmcp`) under their own names,
and adds `render_to_file`.

Prototype. The tools are only registered in the dev build.
Every tool is documented in `packages/app/studio/src/webmcp/README.md`.

## Setup

Install and build the repository first (see the root README), then in this folder:

```bash
npm install
```

It uses Playwright's Chromium if installed (`npx playwright install chromium`), otherwise the installed Google Chrome.

Connect Claude Code, from the repository root:

```bash
claude mcp add opendaw -- node --experimental-strip-types "$PWD/tools/webmcp-server/server.ts"
```

Smoke test, also from the root. It adds a phrase on two units and renders the mixdown and stems:

```bash
npm run demo --prefix tools/webmcp-server
```

## Behaviour

- `render_to_file` writes `<prefix>-mixdown.wav`, plus `<prefix>-stem-<n>-<label>.wav` with `stems: true`. It returns the
  absolute paths and loudness numbers, never audio.
- If the studio already answers at `OPENDAW_URL`, the server uses it. Otherwise it starts `npm run dev:studio` and stops
  it on exit.
- The project lives only in the headless page. It is gone when the server stops.

| Variable | Default | |
|---|---|---|
| `OPENDAW_URL` | `http://localhost:8080` | Use `https://` when certificates exist. Keep port 8080, the sample API's CORS needs it |
| `OPENDAW_DEV_SERVER` | | `off` never starts a dev server |
| `OPENDAW_BROWSER_CHANNEL` | | Force a Playwright channel, e.g. `chrome` |
| `OPENDAW_RENDER_DIR` | `<os tmpdir>/opendaw-renders` | `render_to_file` also takes `outDir` |

## Using a visible tab instead

With the dev server running, connect the relay and open the studio:

```bash
claude mcp add webmcp-relay -- npx -y @mcp-b/webmcp-local-relay@6.2.0 --widget-origin http://localhost:8080
```

Start the relay before loading the page, or reload afterwards. Click once in the page so the browser allows playback. To
turn the relay off, set `localStorage["opendaw-webmcp-relay"] = "off"`.
