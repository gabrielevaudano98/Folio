# Chat providers and models: what can be chosen in the chat

Status: implemented for [#431](https://github.com/gabrielevaudano98/folio/issues/431) and [#435](https://github.com/gabrielevaudano98/folio/issues/435). The code is `src/main/chat/providers.js` (providers, models, effort) and `src/main/chat/service.js` (what counts as usable).
The terms of each provider are in [chat-mode.md](chat-mode.md); this page is the map of what the chat can use and how access is obtained.

## The map

Every provider must support **tool calling**: the chat works on notes through tools, so a model without it cannot be used. Pictures are not sent to any model yet.

| Provider (`id`) | Models in the chat | Access | Effort setting |
|---|---|---|---|
| Anthropic (`anthropic`) | `claude-sonnet-5-5` (default), `claude-opus-5-5`, `claude-haiku-5-5`; another id can be typed in Settings | API key | No (see below) |
| OpenAI (`openai`) | The id set in Settings → AI (no fixed list) | API key, or any OpenAI-compatible address (a custom address needs no key) | `o*` and `gpt-5*` models, on OpenAI's own address only (`reasoning_effort`) |
| ChatGPT plan (`openai-plan`) | `gpt-5`, `gpt-5-mini`, `gpt-4.1`, `gpt-4.1-mini`, `o4-mini`, or the list OpenAI gives the account | Sign in with ChatGPT (Plus or Pro), see chat-mode.md | `o*` and `gpt-5*` models (`reasoning.effort`) |
| Google (`google`) | The id set in Settings → AI | API key | No |
| OpenRouter (`openrouter`) | The id set in Settings → AI | API key | No |
| xAI (`xai`) | The id set in Settings → AI | API key | No |
| On this computer (`local`) | The 15 pinned models of the catalog (`qwen3-0.6b` … `phi4-14b`, `qwen3-14b`), downloaded with consent | None; runs on `127.0.0.1` | No |

Context size depends on the model and is not stored by Folio. Models on this computer use a fixed window (8,192 tokens); the memory of the machine only decides which models are offered (see chat-mode.md). The meter in the chat header shows what was actually used.

## What "usable" means

The chat offers a provider only when it can answer now: a model is chosen and a key was added (or, for OpenAI, a custom address), the ChatGPT plan is signed in with a model chosen, or a model on this computer is chosen. A provider that is not usable is not in the list (the one the conversation already uses stays, marked ✕, so the stale choice can be seen and changed), and a conversation that was started with one that was removed since says so instead of sending anything.

## The selectors

Under the composer: provider, model, effort (only where the table says so) and mode. The choice belongs to the **conversation**: it is saved on the conversation file (`select`: `provider`, `model`, `effort`, `mode`) when a message is sent, comes back when the conversation is opened, and a new chat starts from the defaults of Settings. Changing it in the middle of a conversation applies from the next message. Usage and cost are counted per model, so a conversation that changes model keeps each model's price.

**Effort** is sent only where it is known to work with tool use and Folio's stored messages. Anthropic's extended thinking needs its thinking blocks sent back with every tool result, and Google's needs thought signatures; Folio keeps neither, so those providers have no effort setting rather than one that can fail mid-conversation.

**Mode**:

- *Automatic* (default): the assistant works on its own for ordinary edits, but asks before deleting, overwriting a note or a section, restoring a version or checkpoint, removing slide objects, applying design ideas, or moving a folder or several files at once; as before.
- *Manual*: every change to the notes waits for approval, one step at a time; an approval cannot be remembered for the rest of the chat.

Both modes keep "Let AI edit notes" and the folder barrier: read-only still denies every change and paths outside the folder are refused whatever is approved.
