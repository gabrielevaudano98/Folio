// Folio — board icon packs: small line glyphs on a 24x24 grid, drawn by the kind `icon` or the data key `icon`.
// A pack is data (name -> SVG path of M L H V C A Z commands, stroke only); add one to ICON_PACKS to offer more icons.
// The Basic pack is drawn for Folio (no third-party icon set, no licence to credit).
export const ICON_PACKS = [
  { pack: 'basic', icons: {
    user: 'M12,12 a4,4 0 1 0 0.1,0 Z M4,21 c0,-4.4 3.6,-7 8,-7 s8,2.6 8,7',
    database: 'M4,6 c0,-2 3.6,-3 8,-3 s8,1 8,3 s-3.6,3 -8,3 s-8,-1 -8,-3 M4,6 V18 c0,2 3.6,3 8,3 s8,-1 8,-3 V6 M4,12 c0,2 3.6,3 8,3 s8,-1 8,-3',
    cloud: 'M7,18 a4,4 0 0 1 -0.5,-8 a5.5,5.5 0 0 1 10.6,-1.2 A4.6,4.6 0 0 1 17,18 Z',
    cube: 'M12,2 L21,7 V17 L12,22 L3,17 V7 Z M3,7 L12,12 L21,7 M12,12 V22',
    lock: 'M5,11 H19 V21 H5 Z M8,11 V7 a4,4 0 0 1 8,0 V11',
    key: 'M8,15 a4,4 0 1 1 0.1,0 Z M11,12 L21,2 M17,6 L20,9',
    shield: 'M12,3 L20,6 V12 C20,17 16,20 12,21 C8,20 4,17 4,12 V6 Z',
    mail: 'M3,5 H21 V19 H3 Z M3,5 L12,13 L21,5',
    bell: 'M6,17 V11 a6,6 0 0 1 12,0 V17 L20,19 H4 Z M10,21 H14',
    home: 'M3,11 L12,3 L21,11 M5,9 V21 H19 V9 M10,21 V14 H14 V21',
    folder: 'M3,6 H10 L12,8 H21 V19 H3 Z',
    file: 'M6,3 H14 L19,8 V21 H6 Z M14,3 V8 H19',
    search: 'M10,17 a7,7 0 1 1 0.1,0 Z M15,15 L21,21',
    star: 'M12,3 L14.6,9 L21,9.5 L16.2,13.8 L17.6,20.5 L12,17 L6.4,20.5 L7.8,13.8 L3,9.5 L9.4,9 Z',
    heart: 'M12,20 L4,12 a4.5,4.5 0 0 1 8,-4 a4.5,4.5 0 0 1 8,4 Z',
    check: 'M4,12 L10,18 L20,6',
    warning: 'M12,3 L22,20 H2 Z M12,10 V14 M12,17 V17.5',
    globe: 'M3,12 a9,9 0 1 0 18,0 a9,9 0 1 0 -18,0 M3,12 H21 M12,3 C7,8 7,16 12,21 M12,3 C17,8 17,16 12,21',
    clock: 'M3,12 a9,9 0 1 0 18,0 a9,9 0 1 0 -18,0 M12,7 V12 L16,14',
    code: 'M8,7 L3,12 L8,17 M16,7 L21,12 L16,17 M14,5 L10,19',
    flag: 'M5,21 V3 M5,4 H19 L16,8 L19,12 H5',
  } },
];
const BY_NAME = new Map(ICON_PACKS.flatMap((p) => Object.entries(p.icons)));
/** every icon name, for assistants (list_shape_kinds) and the reference */
export const iconNames = () => [...BY_NAME.keys()];
/** the path of an icon by name (case-insensitive), or null */
export const iconPath = (name) => (typeof name === 'string' ? BY_NAME.get(name.trim().toLowerCase()) ?? null : null);
/** the icon a shape names in its data `icon`, or null (an unknown name draws nothing) */
export const iconOf = (n) => { const v = n.data?.icon; return iconPath(v) ? String(v).trim().toLowerCase() : null; };
/** a glyph in a square of `size` at x,y; drawn with the shape's line class so theme, stroke colour and dashes apply */
export const iconGlyph = (name, x, y, size) => `<g transform="translate(${x},${y}) scale(${size / 24})" stroke-linecap="round" stroke-linejoin="round"><path class="b-line" d="${iconPath(name)}"/></g>`;
