// Folio tests — a value written into JavaScript that the UI tests run in the window (executeJavaScript).
// JSON.stringify plus \u escapes for <, >, / and the two line separators, so the text stays one inert literal.
export const lit = (v) => JSON.stringify(v).replace(/[<>\/\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
