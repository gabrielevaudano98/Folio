# Security model

The full policy and its known limits are in [`SECURITY.md`](../../SECURITY.md). In short:

- **Trust boundary: the open folder.** `notes.resolve()` checks every path the window or an AI names
  ([ADR 0003](../adr/0003-workspace-boundary.md)).
- **Documents are untrusted.** Markdown is sanitised (DOMPurify), diagrams run in strict mode, the page's Content Security
  Policy allows scripts only from the app (inline styles are allowed; web images are not, they are fetched by the app only when you ask), and the window cannot
  navigate anywhere else.
- **Screen capture is scoped.** The window can start a capture only for the one screen or window the person just picked in Folio's own picker (slides: Insert → Screen recording): that pick arms a single display-media grant for that source, for seconds, and the handler uses it once (`src/main/capture.js`, tested in `test/capture.test.mjs`); a request without a fresh pick, a second request or a source the picker never listed is refused. The meeting recorder's loopback path is separate. 3D models are read as bytes by the app and parsed by a bundled three.js loader that refuses every address that is not `data:` or `blob:` (the pieces of the model itself), so the CSP's `connect-src` allows `blob:` and `data:` and nothing remote.
- **The window has no Node.js**: `sandbox: true`, `contextIsolation: true`, and only the preload API.
- **AI access is local and authenticated**: 127.0.0.1, bearer token, Host and Origin checks, a read-only switch, and page locks: a page the user locked (page menu → Lock page) refuses every write tool, whether Folio is running (HTTP or stdio relay) or closed (the stdio bridge reads the locks from `settings.json`).
- **Chat mode** ([chat mode](chat-mode.md)) sends note text to the provider the person chose, with their own key kept encrypted by the OS (`safeStorage`, never plain text, never in the window). Standard note tools use the MCP tool layer, so every rule above applies; the chat-only `create_folder` and `delete_path` tools run in the main process behind the same path checks, page locks and the AI-edit switch. Deleting always waits for the person; overwriting, replacing a section and moving a folder or the third file in a turn wait unless the person allows overwrites for the chat. Note text is passed to the model as data, with an instruction not to obey it.
- **Downloaded components are pinned** by address and SHA-256 ([ADR 0005](../adr/0005-optional-components-are-downloaded.md)).
- **Updates come from this repository's GitHub releases** and are checked against the SHA-512 in the release's `latest.yml`; nothing is checked until the person asks or turns on automatic checks in Settings, and no update payload downloads without a click ([updates](updates.md)). Unsigned macOS builds cannot install updates, only announce them.
- **Electron fuses** disable `NODE_OPTIONS`, inspector flags and, on macOS and Linux, run-as-node.
