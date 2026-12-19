// Folio — which day group of the chat sidebar a conversation belongs to. Pure, so a test can run it without a window.
/** which group of the sidebar a conversation is in: pinned, today, yesterday, the last 7 days, the last 30, older */
export const groupOf = (c, now = Date.now()) => {
  if (c.pinned) return 'pinned';
  const d = new Date(now), day = (n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - n).getTime();
  return c.updated >= day(0) ? 'today' : c.updated >= day(1) ? 'yesterday' : c.updated >= day(8) ? 'week' : c.updated >= day(31) ? 'month' : 'older';
};
