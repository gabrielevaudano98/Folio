// Folio — is chat mode set up, and where does "Ask AI" go. Pure: tested in test/chat-ask.test.mjs.
// `st` is the answer of folio.chat.state(): the provider, its model and whether it has what it needs to answer.

/** a provider is ready when it has a model and a way to answer (a key, a sign-in, a local model or a custom address) */
export const chatReady = (st) => !!st && !!st.config?.models?.[st.config.provider]
  && !!(st.providers?.[st.config.provider]?.local || (st.providers?.[st.config.provider]?.plan && st.plan?.signedIn) || st.keys?.[st.config.provider]?.has || (st.config.provider === 'openai' && st.config.openaiBase));

/** "chat": the in-app agent does it (edits arrive as chat edits); "queue": the request waits for an outside assistant over MCP */
export const askRoute = (st) => (chatReady(st) ? 'chat' : 'queue');
