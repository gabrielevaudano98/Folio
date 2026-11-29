// Folio — the page icon of a page's text (front matter `icon: 🚀`, Notion), for the sidebar. Pure: the main process reads
// the first bytes of each page and calls it, the window calls it after a save. An icon is a short run with a pictograph;
// any other value is an ordinary property and draws nothing.
const FM = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
export function pageIconOf(text) {
  const fm = FM.exec(String(text || ''))?.[1]; if (!fm) return null;
  const m = /^icon:[ \t]*(.*?)[ \t]*$/m.exec(fm); if (!m) return null;
  const v = m[1].replace(/^(["'])(.*)\1$/, '$2').trim();
  return v && [...v].length <= 8 && /\p{Extended_Pictographic}/u.test(v) && !/[\p{L}\p{N}<>&"]/u.test(v.replace(/\p{Extended_Pictographic}|️|‍|\p{Emoji_Modifier}|\p{Regional_Indicator}/gu, '')) ? v : null;
}
