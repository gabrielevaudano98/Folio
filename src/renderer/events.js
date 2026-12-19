// Folio: one registry of delegated document events. Each event type has a single native listener; handlers are
// registered with a selector, a priority and an optional group, so they run in a stated order and a group can be
// removed as a whole (plugin panels, #265). The selector is matched once per event with closest().
export function createEvents(target) {
  const buses = new Map(); // `${type}|${capture}` -> { list, native }
  let seq = 0;

  function bus(type, capture) {
    const key = `${type}|${capture ? 1 : 0}`;
    let b = buses.get(key);
    if (b) return b;
    b = { list: [], native: null };
    b.native = (e) => {
      const el = e.target && e.target.closest ? e.target : null;
      const hit = new Map(); // selector -> closest match for this event
      for (const h of b.list.slice()) { // a handler may add or remove handlers while it runs
        if (h.dead) continue;
        let m = null;
        if (h.selector) {
          if (!hit.has(h.selector)) hit.set(h.selector, el ? el.closest(h.selector) : null);
          m = hit.get(h.selector);
          if (!m) continue;
        }
        if (h.fn(e, m) === 'stop') break;
      }
    };
    target.addEventListener(type, b.native, capture ? true : undefined);
    buses.set(key, b);
    return b;
  }

  // on('click', '[data-x]', (e, el) => …, { priority, group, capture }) → function that removes this handler.
  // Higher priority runs first; equal priority runs in registration order. Returning 'stop' ends the dispatch.
  function on(type, selector, fn, { priority = 0, group = null, capture = false } = {}) {
    const b = bus(type, capture);
    const h = { selector, fn, priority, group, order: seq++, dead: false };
    b.list.push(h);
    b.list.sort((x, y) => y.priority - x.priority || x.order - y.order);
    return () => off(b, h);
  }
  function off(b, h) { h.dead = true; const i = b.list.indexOf(h); if (i >= 0) b.list.splice(i, 1); }
  function offGroup(group) {
    if (group == null || group === '') return; // never sweep the ungrouped handlers
    for (const b of buses.values()) for (const h of b.list.slice()) if (h.group === group) off(b, h);
  }
  function count(type) { let n = 0; for (const [k, b] of buses) if (!type || k.startsWith(type + '|')) n += b.list.length; return n; }
  return { on, offGroup, count };
}

export const events = typeof document !== 'undefined' ? createEvents(document) : null;
