# README screenshots

Real screenshots of Folio, captured with the app running under xvfb on a small sample workspace (a welcome page, a pitch deck,
a system-design board and a budget sheet, built from `test/fixture/`). Retake them with the dev-only `FOLIO_SHOT` script (see `devShot` in src/main/main.js), opening each document and capturing the
window at 1440x900. The app never needs a debugging port (AGENTS.md invariant 4).
Never use mock-ups: every image must show the current app.

To retake: copy the four documents from `test/fixture/` (`Pitch.slides.md`, `System.board.md`, `Budget.sheet.md`, plus a welcome page and `assets/`)
into an empty folder, run an unpackaged build (`npm run build`, then `FOLIO_USER_DATA=<settings dir whose settings.json has {"workspace": "<that folder>"}> FOLIO_SHOT=<steps.json> npx electron .`),
and use one steps file per image: open the document, set `size` to `[1440, 900]`, and capture to `docs/images/<name>.png`.
The step format is in [docs/explanation/testing.md](../explanation/testing.md). `devShot` only runs in an unpackaged build.
