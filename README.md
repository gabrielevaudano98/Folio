<div align="center">

<img src="build/icon.png" alt="Folio" width="120">

# Folio

**Notes, slides, boards and sheets, all plain Markdown, all editable by your AI.**

*Appunti, slide, lavagne e fogli di calcolo: tutto Markdown, tutto modificabile dalla tua AI.*

[![CI](https://github.com/gabrielevaudano98/folio/actions/workflows/ci.yml/badge.svg)](https://github.com/gabrielevaudano98/folio/actions/workflows/ci.yml)
[![CodeQL](https://github.com/gabrielevaudano98/folio/actions/workflows/codeql.yml/badge.svg)](https://github.com/gabrielevaudano98/folio/actions/workflows/codeql.yml)
[![Release](https://img.shields.io/github/v/release/gabrielevaudano98/folio?include_prereleases&label=release)](https://github.com/gabrielevaudano98/folio/releases)
[![Downloads](https://img.shields.io/github/downloads/gabrielevaudano98/folio/total?label=downloads)](https://github.com/gabrielevaudano98/folio/releases)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-black)](LICENSE)
[![Platforms](https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-lightgrey)](#download--scarica)
[![MCP](https://img.shields.io/badge/MCP-built--in-black)](#connect-your-ai)

[**Download**](https://github.com/gabrielevaudano98/folio/releases) · [English](#english) · [Italiano](#italiano) · [Docs](docs/README.md) · [Roadmap](docs/ROADMAP.md)

<br>

<img src="docs/images/write.png" alt="Folio page editor" width="900">

</div>

> Based on Folio by Gabriele Vaudano (https://github.com/gabrielevaudano98/folio)

---

## English

Folio is a desktop app for **macOS, Windows and Linux** where everything you create is a plain `.md` file on your disk, and where **Claude, Cursor, VS Code, Windsurf, LM Studio, Claude Code and any MCP client** can read, search and edit your documents through a built-in **MCP server**. While Folio is open with AI access on, every change the AI makes shows up live, highlighted, with **Undo** and **Review**. No lock-in, no cloud account, no proprietary format.

### Why Folio

- **Your files stay yours.** Plain Markdown in a normal folder. Open them in any editor, sync them with git, Dropbox or iCloud.
- **AI that can actually work in your documents.** 80+ MCP tools: read, search, edit sections, suggest changes and comment, and work on slides, boards and sheets element by element.
- **You stay in control.** Local server on `127.0.0.1` with a token, no access outside the open folder, and a read-only switch. While Folio is open, every AI edit can be reviewed; while it is closed, edits go straight to the folder and are saved in version history.
- **Four document types, one app.** Pages, slides, boards and sheets, each with a visual view and a code view.
- **Fast and robust.** Lossless round-trip (opening a file never rewrites it), atomic writes, per-tab undo, version history.

### One app, four document types

| | |
|---|---|
| **Pages** `name.md`<br>Word-style editor with a ribbon, live Markdown, callouts, tables, Mermaid, KaTeX, wiki links, PDF and HTML export. | **Slides** `name.slides.md`<br>PowerPoint-style editor, 8 templates, transitions, animations, presenter view, import and export of `.pptx`, PDF export. |
| <img src="docs/images/write.png" alt="Pages" width="440"> | <img src="docs/images/slides.png" alt="Slides" width="440"> |
| **Boards** `name.board.md`<br>draw.io-style canvas: flowcharts, UML, ER, architecture, auto-layout, Mermaid and draw.io import, PNG and SVG export. | **Sheets** `name.sheet.md`<br>Excel-grade grid on Univer: ~390 functions, charts, pivots, `.xlsx` import and export, Kanban, fast recalculation. |
| <img src="docs/images/board.png" alt="Boards" width="440"> | <img src="docs/images/sheet.png" alt="Sheets" width="440"> |

*Screenshots are taken from the real app, running on the sample workspace described in [docs/images/README.md](docs/images/README.md).*

### Highlights

- **Write, Split, Read** views, tabs, folder tree, quick open `⌘P`, command palette `⌘⇧P`, search across all notes `⌘⇧F`
- **Chat mode** with your own API keys (BYOK) or local models, bound to a folder, with `@` mentions and per-turn undo
- Paste or drag images and files: they are stored in a hidden `.asset/` folder next to the note
- **Version history** for every document (git commits too), compare and restore
- **Optional meeting recorder** (Windows): local Whisper transcription, nothing leaves your computer
- **Italian and English** interface, light and dark themes, accessible by design (visible focus, reduced motion)
- Built-in **auto-update** from GitHub releases (only when you ask, or if you turn it on)

### Download / Scarica

Get the latest build from the [**Releases page**](https://github.com/gabrielevaudano98/folio/releases).

| Platform | File |
|---|---|
| macOS | `Folio-<version>-universal.dmg` |
| Windows | `Folio-Setup-<version>-<arch>.exe` (`x64` or `arm64`) or `Folio-Portable-<version>.exe` |
| Linux | `Folio-<version>-x86_64.AppImage` |

> Builds are **not code-signed yet** (signing arrives with 2.0). On macOS, open the app the first time with right click, then Open. On Windows, SmartScreen asks for confirmation: choose *More info*, then *Run anyway*.

### Connect your AI

Open **AI → Connect AI Assistants…** (`⌘⇧A`) or click the box at the bottom of the sidebar.

| App | How |
|---|---|
| Claude Desktop, Cursor, VS Code, Windsurf, LM Studio | Click **Connect**: Folio writes the MCP config (and backs up the old one). Restart the app. |
| Claude Code | Copy the `claude mcp add folio …` command shown in the panel |
| Any other client | Streamable HTTP URL `http://127.0.0.1:<port>/mcp` plus the Bearer token from the panel. The default port is 47321. |

The stdio bridge uses Folio's own executable (`--mcp-stdio`), so **you do not need Node**. Full tool list: [docs/reference/mcp-tools.md](docs/reference/mcp-tools.md). File formats: [docs/FORMATS.md](docs/FORMATS.md).

### Build from source

Node 22.12 or later.

```bash
git clone https://github.com/gabrielevaudano98/folio.git
cd folio
npm ci
npm start          # development
npm test           # formats, MCP end to end, UI smoke tests
npm run dist:mac   # or dist:win, dist:linux
```

### Roadmap

Follow the plan in [docs/ROADMAP.md](docs/ROADMAP.md) and the current state in [docs/STATUS.md](docs/STATUS.md). Next up: **2.0 with signed and notarized builds**, then more Sheets, Slides and Board power features.

### Contributing

Issues, ideas and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) (structure, invariants, commands), and report security problems as described in [SECURITY.md](SECURITY.md). If Folio is useful to you, a **star** helps other people find it.

---

## Italiano

Folio è un'app desktop per **macOS, Windows e Linux** in cui tutto ciò che crei è un normale file `.md` sul tuo disco, e in cui **Claude, Cursor, VS Code, Windsurf, LM Studio, Claude Code e qualsiasi client MCP** possono leggere, cercare e modificare i tuoi documenti tramite un **server MCP** integrato. Con Folio aperto e l'accesso AI attivo, ogni modifica dell'AI appare subito, evidenziata, con **Annulla** e **Rivedi**. Nessun lock-in, nessun account cloud, nessun formato proprietario.

### Perché Folio

- **I tuoi file restano tuoi.** Markdown semplice in una cartella normale: aprili con qualsiasi editor, sincronizzali con git, Dropbox o iCloud.
- **Un'AI che lavora davvero nei tuoi documenti.** Oltre 80 strumenti MCP: leggere, cercare, modificare sezioni, proporre modifiche e commentare, lavorare su slide, lavagne e fogli elemento per elemento.
- **Il controllo è tuo.** Server locale su `127.0.0.1` con token, nessun accesso fuori dalla cartella aperta, interruttore di sola lettura. Con Folio aperto ogni modifica dell'AI si può rivedere; con Folio chiuso viene scritta direttamente nella cartella e salvata nella cronologia.
- **Quattro tipi di documento in un'app.** Pagine, slide, lavagne e fogli, ognuno con vista visuale e vista codice.
- **Veloce e robusto.** Round-trip senza perdite (aprire un file non lo riscrive mai), scritture atomiche, annulla per ogni scheda, cronologia delle versioni.

### Quattro tipi di documento

| File | Tipo | Cosa offre |
|---|---|---|
| `nome.md` | **Pagina** | Editor stile Word con barra multifunzione, Markdown dal vivo, callout, tabelle, Mermaid, KaTeX, wiki link, export PDF e HTML |
| `nome.slides.md` | **Slide** | Editor stile PowerPoint, 8 template, transizioni, animazioni, vista relatore, import ed export `.pptx`, export PDF |
| `nome.board.md` | **Lavagna** | Canvas stile draw.io: flowchart, UML, ER, architettura, auto-layout, import Mermaid e draw.io, export PNG e SVG |
| `nome.sheet.md` | **Foglio** | Griglia di livello Excel su Univer: ~390 funzioni, grafici, pivot, import ed export `.xlsx`, Kanban, ricalcolo veloce |

Le immagini sopra sono screenshot dell'app reale. La sintassi dei formati è in [docs/FORMATS.md](docs/FORMATS.md).

### In evidenza

- Viste **Write, Split e Read**, schede, albero cartelle, apertura rapida `⌘P`, palette comandi `⌘⇧P`, ricerca in tutte le note `⌘⇧F`
- **Modalità Chat** con le tue chiavi API (BYOK) o modelli locali, legata a una cartella, con menzioni `@` e annulla per ogni turno
- Incolla o trascina immagini e allegati: finiscono nella cartella nascosta `.asset/` accanto alla nota
- **Cronologia delle versioni** per ogni documento (anche i commit git), confronto e ripristino
- **Registratore di riunioni** opzionale (Windows): trascrizione locale con Whisper, nulla lascia il computer
- Interfaccia in **italiano e inglese**, tema chiaro e scuro, accessibilità curata (focus visibile, movimento ridotto)
- **Aggiornamento automatico** dalle release di GitHub (solo se lo chiedi o lo attivi)

### Scarica

Scarica l'ultima versione dalla [**pagina delle Release**](https://github.com/gabrielevaudano98/folio/releases): `.dmg` per macOS, `.exe` (installer o portable) per Windows, `.AppImage` per Linux.

> Le build **non sono ancora firmate** (la firma arriva con la 2.0). Su macOS la prima apertura va fatta con clic destro → Apri. Su Windows SmartScreen chiede conferma: scegli *Ulteriori informazioni*, poi *Esegui comunque*.

### Collega la tua AI

Apri **AI → Connect AI Assistants…** (`⌘⇧A`) oppure clicca il riquadro in basso nella barra laterale.

| App | Come |
|---|---|
| Claude Desktop, Cursor, VS Code, Windsurf, LM Studio | Pulsante **Connect**: Folio scrive la config MCP (con backup della precedente). Poi riavvia l'app. |
| Claude Code | Copia il comando `claude mcp add folio …` mostrato nel pannello |
| Altri client | URL Streamable HTTP `http://127.0.0.1:<porta>/mcp` più il token Bearer dal pannello. La porta predefinita è 47321. |

Il bridge stdio usa l'eseguibile stesso di Folio (`--mcp-stdio`): **non serve installare Node**. Elenco degli strumenti: [docs/reference/mcp-tools.md](docs/reference/mcp-tools.md).

### Compilare dai sorgenti

Node 22.12 o successivo.

```bash
git clone https://github.com/gabrielevaudano98/folio.git
cd folio
npm ci
npm start          # sviluppo
npm test           # formati, MCP end to end, smoke test dell'interfaccia
npm run dist:mac   # oppure dist:win, dist:linux
```

### Roadmap e contributi

Piano in [docs/ROADMAP.md](docs/ROADMAP.md), stato attuale in [docs/STATUS.md](docs/STATUS.md). Prossimo passo: **2.0 con build firmate e notarizzate**. Idee, issue e pull request sono benvenute: leggi [CONTRIBUTING.md](CONTRIBUTING.md) e [AGENTS.md](AGENTS.md), e segnala i problemi di sicurezza come in [SECURITY.md](SECURITY.md). Se Folio ti è utile, una **stella** aiuta altri a trovarlo.

---

<div align="center">

Released under the [AGPL-3.0](LICENSE) · Based on Folio by Gabriele Vaudano · Built with Electron, TipTap, CodeMirror, Univer and the Model Context Protocol

</div>
