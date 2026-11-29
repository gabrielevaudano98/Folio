# Project memory

Decisions and current state that are not obvious from the code. Short on purpose: it is for any agent or person picking
Folio up. Detail lives in [STATUS.md](STATUS.md), [ROADMAP.md](ROADMAP.md) and the [ADRs](adr/).
**Agents: update this file in the same PR whenever a decision or the status changes** (rule in [AGENTS.md](../AGENTS.md)).
No secrets, tokens, emails or personal data here.

*Last updated: 29 November 2026 · `main` at 1.7.0.*

## What Folio is
Electron desktop app (Windows, macOS, Linux build in CI) for Markdown documents: pages, slides, boards and sheets, all
plain `.md` files that AI assistants edit through MCP. Maintainer: Gabriele Vaudano (writes Italian; code, docs and PRs
are in English).

## Priorities
Robustness, stability and speed, in that order of concern. Lossless round-trip and data safety win over new features.
Folio Sheets targets: recalculation under 1 s, opening a big workbook under 4 s, incremental recalculation.

## Decisions
- **No code signing for now.** There are no certificates. Signing and notarisation (#3 macOS, #4 Windows) move to milestone 2.0, a few weeks out. Builds are unsigned.
- **Release rule.** When a batch of tasks is merged to `main`, even if follow-ups remain, bump the version and publish a GitHub release (see [release how-to](how-to/release.md)). Auto-update reads GitHub releases.
- **Milestone 1.8 keeps everything except signing.** Later milestones (1.9, 1.10 and on) will be defined by the maintainer.
- **Merging is delegated.** Agents may merge their own green PRs and cut releases without asking, unless a step needs a person.
- **Budget.** Avoid heavy token use. At most about two parallel jobs; rely on CI instead of local full test suites.
- **Review bots.** CodeRabbit, cubic and CodeAnt review every PR. Address their findings before merging.
- **Board upgrade** is planned as epic #107 with phases MVP #108, V1 #109, V2 #110 (see ADR 0014 for ELK).
- **Chat mode** (BYOK AI chat bound to a folder) is merged (#114, #125). Phase 3 (#105, use an AI subscription) needs a person to read each provider's terms of service first; never reuse another vendor's OAuth tokens or reverse-engineered sessions.
- **Folio Sheets** runs on Univer; the Excel-style ribbon and Univer UI land in 1.8 (PR #122).

## Current focus
Milestone 1.8 (GitHub milestone "1.8"), open items on 29 Nov 2026:
- Board upgrade: #107 (epic), #109 (V1), #110 (V2). MVP and parts of V1 are merged (D2, DOT and JSON Canvas import and export, notes, status, visual diff).
- Chat mode: #102 (epic), #104 (project context, memory, cost meter, turn undo), #105 (subscriptions, needs a person), #106 (project management and review in the chat).
- Slides leftovers: #94 (screen recording, screenshots, 3D), #95 (remove picture background), #96 (live captions), #97 (export as video, GIF or images).
- Performance: #90 (startup and long-page opening over the 100 ms budget; re-measure first).
- Pages: #85 and #87 are nearly done; PR #142 (sub-pages in the tree) closes the last #85 item except image alignment, which has no lossless syntax.
- Milestone 2.0: #3 and #4 (code signing).

The live list is always [GitHub Issues](https://github.com/gabrielevaudano98/folio/issues); this section is a snapshot.

## Working with several agents (Claude and Codex)
Rules are in [AGENTS.md](../AGENTS.md#working-rules-for-agents). In short: read this file and STATUS.md first, one agent per
PR or branch, never push to a branch another agent worked on in the last day, claim an issue before starting, and say in
the PR description what you changed and what is left.

## Change log of this file
- 2026-11-29: created.
