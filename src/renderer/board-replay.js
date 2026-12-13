// Folio — history replay of a board: one stored revision drawn read-only, and the step between revisions.
// Pure: no canvas, no store. The History panel (history-view.js) feeds it the saved text of each revision.
import { loadBoard } from './board-doc.js';
import { splitPages, pageLabel } from './board-pages.js';
import { renderBoardSvg } from './board-render.js';

/**
 * The first page of a board file as a still SVG, `pages` is how many pages the file has. A hidden layer is not drawn (renderBoardSvg).
 * Text that is not a board (or a broken one) gives { svg: '' }, so the panel falls back to the source.
 */
export function revisionSvg(text, opts = {}) {
  try {
    const pages = splitPages(text);
    const { doc, model } = loadBoard(pages[0].text);
    if (!model.nodes.length && !(model.drawings || []).length) return { svg: '', pages: pages.length, page: pageLabel(pages[0]) };
    return { svg: renderBoardSvg(model, { title: doc.title, theme: opts.theme || 'light', measure: opts.measure, maxSize: 1600 }), pages: pages.length, page: pageLabel(pages[0]) };
  } catch { return { svg: '', pages: 0, page: '' }; }
}

/** the id one step from `id` in a newest-first list (dir -1 older, +1 newer, in time); stays put at either end */
export const stepId = (ids, id, dir) => { const i = ids.indexOf(id); if (i < 0) return ids[0] ?? null; return ids[Math.min(ids.length - 1, Math.max(0, i - dir))]; };
