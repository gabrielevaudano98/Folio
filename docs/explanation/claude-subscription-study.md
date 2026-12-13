# Study: connecting Claude through a subscription instead of an API key

Status: study only ([#432](https://github.com/gabrielevaudano98/folio/issues/432)); **nothing is implemented, on purpose**. Checked on 2026-12-13 against Anthropic's own pages (links below). Terms change: read them again before building anything.

## What the primary sources say

[Claude Code: Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance), section *Authentication and credential use*:

- OAuth sign-in "is intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans and is designed to support ordinary use of Claude Code and other native Anthropic applications".
- "Developers building products or services that interact with Claude's capabilities, including those using the Agent SDK, should use API key authentication through Claude Console or a supported cloud provider. Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens — sign-in to a Claude account must complete through Anthropic's own flow."
- The one stated exception: it does not "prevent an end user from signing in to the **unmodified Claude Code binary** with their own Claude subscription".
- Running Claude Code inside a product (preinstalled or hosted) needs Anthropic's Commercial Terms, an unmodified binary, and each end user authenticating with their own credentials.

[Use the Claude Agent SDK with your Claude plan](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) (page dated 2026-10-30): a June 2026 change that would have moved Agent SDK and third-party app usage onto separate credits was paused ("for now, nothing has changed"); Max, Ultra and Team plans now include monthly API credits, which apply to an API key from a linked Console organization. Press coverage ([VentureBeat, May 2026](https://venturebeat.com/technology/anthropic-reinstates-openclaw-and-third-party-agent-usage-on-claude-subscriptions-with-a-catch)) shows the rules for third-party tools have changed more than once this year.

## What this means for Folio

Folio is a third-party application. Offering "Sign in with Claude" and sending chat requests with the person's Free/Pro/Max/Ultra credentials is exactly what the page says is not permitted, and storing the token in Folio's keychain would be to "collect, store, or intermediate" it. So:

1. **No OAuth sign-in with a Claude account in Folio.** Not implemented, and not planned.
2. **The supported way stays the API key** (Settings → AI → Anthropic), billed on the person's Console account. Max/Ultra/Team plans include monthly API credits that work with a key from a Console organization linked to the plan (an unlinked key is billed as normal API use): this is the closest legitimate "use my plan" route and needs no code. Worth a line in the Settings help text.
3. **Not the same as OpenAI.** The ChatGPT plan route (`openai-plan`) exists because OpenAI publishes a sign-in flow for open-source apps; Anthropic publishes none for third parties.

## Routes that are allowed because Folio never holds a Claude credential

The ban above is about Folio *using* a person's plan. The reverse direction needs no Claude login in Folio: the person's own Claude app calls Folio as a tool.

| Route | Whose sign-in | Allowed for a plan? | Source |
| --- | --- | --- | --- |
| Official Claude apps (web, desktop, mobile) | the person, in Anthropic's own app | Yes, this is what plans are for ("native Anthropic applications") | [Legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) |
| Connectors / custom connectors (Claude calls a *remote* MCP server; Folio's server is local, so this needs a separately deployed one) | the person, in the Claude app | Yes, a feature of the app | [Get started with custom connectors using remote MCP](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp), [Use connectors to extend Claude's capabilities](https://support.claude.com/en/articles/11176164-use-connectors-to-extend-claude-s-capabilities) |
| Claude Desktop with a local MCP server (Folio's *Connect* step in the getting-started tutorial) | the person, in Claude Desktop | Yes: Claude runs in Anthropic's own app and Folio only provides tools; Folio's reading, not confirmed by Anthropic: the Claude Code credential rules concern Claude Code's own sign-in, which this route does not use | [Getting started with local MCP servers on Claude Desktop](https://support.claude.com/en/articles/10949351-getting-started-with-local-mcp-servers-on-claude-desktop) |
| Claude Code using an MCP server (Folio's MCP server as a tool) | the person, in the unmodified Claude Code binary | Yes, the stated exception | [Connect Claude Code to tools via MCP](https://code.claude.com/docs/en/mcp), [Authentication](https://code.claude.com/docs/en/authentication) |

Folio already ships a local MCP server for notes, so a person with a Claude plan can use it today from Claude Desktop or unmodified Claude Code without any change in Folio, and Folio stores no Claude token. Remote custom connectors require a separately deployed remote MCP server; which plans offer them changes, so check the linked pages before promising a plan to a user.

## Option left open: drive the person's own Claude Code

The only door the text leaves is the end user signing in to the unmodified Claude Code binary. A bridge in which Folio starts the person's own installed `claude` (their sign-in, their binary, Folio storing no token) is conceivable. It is **not** built here because:

- the page ties "running Claude Code in your products" to the Commercial Terms, and it is not clear whether launching a locally installed CLI from a desktop app counts;
- the plan-versus-credits rules for programmatic (`claude -p`, Agent SDK) use have flipped during 2026 and may flip again;
- Folio's tools, approvals and undo are built around the chat agent in `src/main/chat`; Claude Code would bring its own tool loop and permission model, so the safety guarantees would have to be re-established.

If this is wanted, the next step is a written answer from Anthropic (their sales contact is on the legal page) saying whether a desktop app may launch the user's own `claude` for the user's own requests. Until then: do not implement.

## Recommendation

Close #432 as studied: keep API-key access, document the plan credits that apply to an API key, and do not build subscription sign-in. Revisit only with Anthropic's written confirmation.
