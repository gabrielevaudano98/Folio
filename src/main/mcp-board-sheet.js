// Folio MCP — structured tools for boards and sheets, so an assistant changes one shape or one cell instead of rewriting
// the file. Boards are addressed by shape and connector id; every board write goes through board-ops (one transactional
// batch) and the line-preserving writer, so only the lines of the elements that changed are touched. Sheets are
// addressed by sheet name and A1 address.
import { z } from 'zod';
import { createPatch } from 'diff';
import { iconNames } from '../renderer/board-icons.js';
import { SHAPES, ARROWS, LIBRARY, CONTAINERS, LAYOUT_ENGINE, defaultSize, autoLayout } from '../renderer/board-core.js';
import { parseBoardDoc, boardModel, writeBoardDoc, revisionOf, nearest, rankByVotes } from '../renderer/board-doc.js';
import { applyOps, summarize, makeId, BoardOpError, OP_NAMES, LIMITS } from '../renderer/board-ops.js';
import { loadEnginesFor } from '../renderer/board-layout.js';
import { boardLegend } from '../renderer/board-legend.js';
import { boardIssues, describeBoard, findShapes } from '../renderer/board-lint.js';
import { diffBoards } from '../renderer/board-diff.js';
import { renderBoardSvg, sourceFromSvg } from '../renderer/board-render.js';
import { viewModel, boardToStructurizr } from '../renderer/board-views.js';
import { parseCsv, boardToCsv, parseSql, boardToSql, parseOutline, boardToOutline } from '../renderer/board-data.js';
import { diagramKind } from '../renderer/board-diagram-core.js';
import { pageSlice, pageLabel, splitPages, PAGE_HEAD } from '../renderer/board-pages.js';
import { boardConsistency } from './board-consistency.js';
import { BOARD_TEMPLATES, boardTemplateNames } from '../renderer/board-templates.js';
import { layerOf, layerNames, isLocked, layerState } from '../renderer/board-layers.js';
import { structureOf } from '../renderer/board-sequence.js';
import { parseMermaid, boardFromMermaid, mergeOpsFromMermaid, boardToMermaid, importFromBoard } from '../renderer/board-mermaid.js';
import { parseD2, boardToD2, parseDot, boardToDot, parseCanvas, boardToCanvas, boardFromImport, detectDiagram } from '../renderer/board-formats.js';
import { parseBpmn, boardToBpmn } from '../renderer/board-bpmn.js';
import { parseTfstate } from '../renderer/board-terraform.js';
import { redactModel, REDACT } from '../renderer/board-redact.js';
import { readDrawio, boardToDrawio, drawioSvg, parseExcalidraw, boardToExcalidraw } from '../renderer/board-interop.js';
import { parseWorkbook, serializeWorkbook, parseAddr, addr } from '../renderer/sheet-core.js';

const MAX_ROWS = 5000, MAX_COLS = 200; // a stray address like XFD1048576 must not allocate a million rows
const ro = { readOnlyHint: true, openWorldHint: false };
const rw = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false };
const bpath = z.string().describe('Path of a .board.md note');
const spath = z.string().describe('Path of a .sheet.md note');
const sid = z.string().regex(/^[A-Za-z_][\w-]*$/).describe('Shape id (letters, digits, _ and -; starts with a letter or _)');
// a title becomes a Markdown heading above the board: one line, so it can never open a block of its own
const oneLine = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim();
const oneLineTitle = z.string().max(200).regex(/^[^\r\n]*$/, 'A title is one line').optional();
const cid = z.string().regex(/^[A-Za-z_][\w-]*$/).describe('Connector id, written as =id after the connector (letters, digits, _ and -; starts with a letter or _); not a shape id');
const style = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional();
const data = z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional().describe('Key/value data (owner, status, link…); null removes a key');
const cellValue = z.union([z.string(), z.number(), z.boolean(), z.null()]);
const port = z
  .union([z.enum(['top', 'right', 'bottom', 'left']), z.string().regex(/^(0(\.\d{1,3})?|1(\.0{1,3})?),(0(\.\d{1,3})?|1(\.0{1,3})?)$/)])
  .describe(
    'A side (top, right, bottom, left), or a point of the shape\'s box as fractions "x,y" from 0 to 1, e.g. "0.25,1" (a quarter along the bottom edge)',
  );
const baseRev = z.string().optional().describe('The revision returned by your last read or write; if the board changed since, nothing is written and the changes are listed');
const force = z.boolean().optional().describe('Also move, resize or remove locked shapes');
const tags = z.array(z.string()).optional();
const page = z.string().max(200).optional().describe('The page of a board file that has several (## Page: Name); the first page when left out. The same name as get_board lists in pages');

export const REFERENCE = `board-md (Folio .board.md) for assistants

A board is one \`\`\`board block (what the diagram says) and, after it, an optional <!-- board-view --> comment (where things sit and how they look). You never need coordinates: a shape without a position is placed by auto layout when drawn.

CODE (one element per line)
  id: kind "Label" in parent #tag {key: value; other: value}
    id: letters, digits, - and _, starting with a letter or _; unique on the board.
    kind: rect (default) rounded ellipse circle diamond terminator parallelogram cylinder document note class table actor component server queue browser group swimlane frame package icon … (list_shape_kinds)
    icon: a glyph named by the data key icon ({icon: database}); any shape may carry the key and shows a small glyph in its corner; names: ${iconNames().join(' ')}
    in parent: containment; the parent is usually a group, swimlane, frame or package.
    #tags and {data} are free (owner, status, link…). class, interface, table and note take body lines between [ and ].
  a -> b "label" =id          connector; =id names it (needed to style it or address it later)
  a -> b, c                   fan-out: two connectors
  a -> b -> c                 chain
  a.right -> b.left           pick the sides
  operators: -> arrow  --> dashed arrow  -- line  .. dashed line  <-> both ends  -|> inheritance  ..|> realization  *-- composition  o-- aggregation  ..> dependency  ->> message (call)  -->> return
VIEW (by id, one line each, line order = drawing order)
  api @400,100 150x70 {fill: #eee} locked     e1 {route: curved} from=right to=left     #critical {stroke: #555}

TOOLS
apply_board_ops {path, ops, dry_run?, base_revision?, force?}: one batch, all or nothing; later ops may use ids made earlier. Ops:
  {"op":"add","id":"api","kind":"component","label":"Orders API","in":"backend","tags":["critical"],"data":{"owner":"payments"}}
  {"op":"update","id":"api","label":"…","kind":"…","in":"…","data":{"status":null},"style":{"fill":"#eee"},"x":10,"y":20,"locked":true}
  {"op":"remove","id":"api"}   {"op":"connect","from":"a","to":"b","arrow":"->","label":"…","id":"e1"}
  {"op":"update_connector","id":"e1","label":"…","arrow":"-->","style":{"route":"curved"}}  (or "from"+"to" instead of id); also "via":[[x,y],…] (null clears), "new_from"/"new_to" to reconnect an end
  looks that are only drawn (nothing else changes): connector style {"jumps":true} hops over the connectors it crosses, {"flow":true} animates the line (the animation follows the viewer's reduced-motion setting); "labelAt":0.3 moves a label along its line; "fromPort":"0.25,1" is a point of the shape's box; start and end labels are the connector data keys startLabel and endLabel; {"underline":true} in a style underlines a label. Labels may use **bold**, *italic*, \`code\`, ++underline++ and [text](https://link); %key% in a label shows that data key of the shape (or connector); the data key tooltip is the hover text, and hovering shows the shape's data and notes
  {"op":"disconnect","from":"a","to":"b"}   {"op":"move","id":"a","x":0,"y":0}   {"op":"move","ids":["a","b"],"dx":40,"dy":0}
  {"op":"resize","id":"a","w":160,"h":80}  {"op":"set_parent","id":"a","parent":"g"}  {"op":"lock","ids":["a"]}
  {"op":"front","ids":["a"]}  {"op":"back","ids":["a"]}  {"op":"pin","ids":["a"]} (keeps a shape where it is drawn now)  {"op":"unpin","ids":["a"]}  {"op":"collapse","id":"g","collapsed":true}
  place a shape against another instead of giving x and y (add or move; one of below, above, left_of, right_of, "gap" 50 by default): {"op":"add","id":"cache","kind":"rect","below":"api"}  {"op":"move","id":"cache","right_of":"api","gap":30}
  {"op":"align","ids":["a","b"],"to":"left"} (left center right top middle bottom)  {"op":"distribute","ids":["a","b","c"],"axis":"horizontal","gap":40} (no gap: even, inside their span)
  {"op":"tidy"} snaps placed shapes to the 10 px grid and lines up the ones that nearly line up ("ids" limits it)
  {"op":"layout","dir":"LR","engine":"dagre"} (engine: dagre, elk, tree, org, radial, mindmap, circle, grid, route; "scope":"auto" places only shapes without a position, the others never move; with elk they are placed among the pinned ones; "container":"g" lays out only what is in that container, inside it; "dirs":{"g":"TB"} gives a container its own direction, elk only; engine "route" moves nothing and drops the connectors' bend points)
  drawings (view only; nothing connects to them): {"op":"draw","kind":"pen","x":0,"y":0,"src":"M0,0 l10,4 8,-2","style":{"stroke":"#d33","width":2}}
  {"op":"draw","kind":"image","x":0,"y":0,"w":200,"h":120,"src":".asset/shot.png"}  {"op":"update_drawing","id":"pen","dx":10}  {"op":"erase","ids":["pen"]}
  {"op":"autoshape","id":"pen","as":"box"} turns a closed pen stroke into the best-fitting rect, ellipse, diamond or triangle (optional "kind" forces a shape; an open or odd stroke is refused)
  notes (## Notes under the board, numbered from 1): {"op":"add_note","on":["pay"],"text":"Retry?","kind":"question"} (kind: note question task decision open; "owner":"ada" adds @ada)
  {"op":"resolve_note","note":1}  {"op":"remove_note","note":1}   status: {"op":"set_status","id":"pay","status":"In review"} (no id: the board; Draft, In review, Approved, Blocked; null clears)
  guides (lines across the board that shapes snap to): {"op":"guides","x":[240,480],"y":[120]} (each side given replaces it; [] clears)
  layers (a shape is on the layer in its data): {"op":"set_data","id":"a","data":{"layer":"drafts"}}  {"op":"layer","name":"drafts","hidden":true,"locked":true} (hidden: not drawn or exported; locked: no move, resize or remove unless force; both false clears; "remove":true also takes its shapes off)
  sequence diagrams (connectors between two lifelines are messages, numbered from 1 in code order): {"op":"sequence","autonumber":true,"fragments":[{"kind":"alt","label":"found","from":2,"to":4,"branches":[{"label":"missing","at":4}]}],"activations":[{"id":"api","from":1,"to":3}]}
    kinds: loop alt opt par break critical (branches: alt else, par and, critical option). Each key given replaces that part; fragments:[] clears. In the code these are lines between the messages: autonumber, loop "label" … else "label" … end, activate id, deactivate id
add_note, resolve_note, set_status: the same as single tools.  diff_board_versions {path, from, to?}: what changed (current, a version id, a revision, git:HEAD).
align_shapes, distribute_shapes, tidy_board: the same as the ops.  layout_board {engine, dir, scope: all|auto, container, dirs, preview, pin, unpin}: layout, with preview:true returning the moves and the diff without writing; pin and unpin (ids) alone only pin or unpin.  check_board_consistency: links in and out, and shapes' src paths, against the folder.  get_frames: frames and what is in them.  set_frames {frames:[{id,label?,ids}]}: puts shapes into frames, making the frames that are missing.
create_flow: steps, lanes and transitions in, a laid-out board out.  create_board {path, template}: a starter board (flowchart, c4-context, org-chart, mind-map, sequence).  set_layer {name, hidden?, locked?, ids?, remove?}: a layer's state and its shapes.  set_rules {rules} / get_board_rules: the style rules of the view ({tag, style} or {when:{key,op,value}, style}), layers and the architecture rules of the front matter.  describe_board: outline.  get_board: detail concise|full.
find_shapes, get_board_issues (lint), render_board (svg or text), import_diagram (Mermaid, D2, DOT, JSON Canvas, draw.io, BPMN 2.0 XML, Terraform state, Excalidraw, CSV/TSV, SQL DDL, outline/mind map, Folio SVG), export_board (mermaid, d2, dot, canvas, drawio, drawio_svg, bpmn, excalidraw, structurizr, csv, sql, outline, svg; or one named view). redact masks parts of the export, for sharing a diagram without its content: "labels" (shape labels and bodies become "kind n", connector labels "[redacted]", the title goes), "data" (data keys and tags), "notes"; ids are kept, and an svg then carries no board source.
Each write returns created ids, the changes, new issues and a revision; pass it as base_revision next time.

EXAMPLE 1, a flowchart in one call
apply_board_ops {"path":"Signup.board.md","ops":[
 {"op":"add","id":"start","kind":"terminator","label":"Start"},
 {"op":"add","id":"form","label":"Fill in the form"},
 {"op":"add","id":"ok","kind":"diamond","label":"Valid?"},
 {"op":"add","id":"done","kind":"terminator","label":"Account created"},
 {"op":"connect","from":"start","to":"form"},{"op":"connect","from":"form","to":"ok"},
 {"op":"connect","from":"ok","to":"done","label":"yes"},{"op":"connect","from":"ok","to":"form","label":"no"}]}

EXAMPLE 2, containers
 {"op":"add","id":"backend","kind":"group","label":"Backend"},
 {"op":"add","id":"api","kind":"component","label":"Orders API","in":"backend"},
 {"op":"add","id":"db","kind":"cylinder","label":"Orders DB","in":"backend"},
 {"op":"connect","from":"api","to":"db","label":"SQL"}

EXAMPLE 3, what the file then holds
\`\`\`board
backend: group "Backend"
api: component "Orders API" in backend
db: cylinder "Orders DB" in backend
api -> db "SQL"
\`\`\`

EXAMPLE 4, one change, one line
{"op":"update","id":"ok","label":"Email valid?"} rewrites only the line of ok.`;

export const BOARD_TOOLS = [
  {
    name: 'get_board_reference',
    title: 'Board reference',
    write: false,
    annotations: ro,
    description:
      'The board-md grammar, the apply_board_ops operations and four worked examples, in under 1,500 tokens. Read it once before building or editing boards.',
    input: {},
  },
  {
    name: 'get_board',
    title: 'Get board',
    write: false,
    annotations: ro,
    description:
      'Read a .board.md note. detail "full" (default): shapes with id, shape (the kind), label, in (the container), tags, data, x, y, w, h, auto, style, locked and body; connectors with id, from, fromPort, to, toPort, op, label, style, data, via and labelAt; plus rules, notes, the ranking (only when a shape has `votes` data: most votes first; set votes with set_data), the legend (one entry per look the board uses: a shape kind with its fill, stroke and line, or a connector style, named by a tag its members share, else their label or kind), unreadable lines, warnings and the revision. detail "concise": id, shape, label, in, tags and data for shapes, from, to, op, label and id for connectors (no positions, styles, rules, notes or legend). Scope it with ids, tag, or around (an id and its neighbours, depth hops).',
    input: {
      path: bpath,
      page,
      detail: z.enum(['concise', 'full']).optional(),
      ids: z.array(z.string()).optional(),
      tag: z.string().optional(),
      around: z.string().optional(),
      depth: z.number().int().min(1).max(5).optional(),
    },
  },
  {
    name: 'describe_board',
    title: 'Describe board',
    write: false,
    annotations: ro,
    description:
      'A compact outline of a board: ids, kinds, labels, containment, tags, data and connectors, without positions or styling. Much smaller than get_board on large boards.',
    input: { path: bpath },
  },
  {
    name: 'find_shapes',
    title: 'Find shapes',
    write: false,
    annotations: ro,
    description:
      'Shapes matching every filter given: text (in id, label, body or data values), kind, tag, data (a key, or {key: value}), in (inside a container, at any depth). With scope "folder" (path left out) it searches every .board.md note of the workspace, every page, and each hit carries its path; at most 200 boards are read, results come in pages (limit up to 200, default 50, offset) with the total.',
    input: {
      path: bpath.optional(),
      scope: z.enum(['board', 'folder']).optional(),
      limit: z.number().int().min(1).max(200).optional(),
      offset: z.number().int().min(0).max(100000).optional(),
      text: z.string().optional(),
      kind: z.string().optional(),
      tag: z.string().optional(),
      data: z.union([z.string(), z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))]).optional(),
      in: z.string().optional(),
    },
  },
  {
    name: 'list_shape_kinds',
    title: 'List shape kinds',
    write: false,
    annotations: ro,
    description:
      'The shape kinds a board can use, by library (general, flowchart, UML, entity relation, architecture, containers), the icon names (kind icon or data key icon), and the connector operators. query filters by name.',
    input: { query: z.string().optional() },
  },
  {
    name: 'get_board_issues',
    title: 'Board issues',
    write: false,
    annotations: ro,
    description:
      'Lint a board: unreadable lines, unknown kinds, view lines for missing ids, duplicate or self connectors, shapes named only by connectors, unconnected shapes, decisions with fewer than two exits, shapes outside their container; layout checks (overlaps, labels that do not fit, crossings, shapes no path from the start reaches); review basics (missing title, unlabeled connectors); accessibility (a label below 4.5:1 against what it is drawn on, 3:1 when large; a shape whose outline and fill are both below 3:1 against what is around it; a connector below 3:1 against the board), in the light and the dark theme, with the shape id; only plain colours are measured.',
    input: { path: bpath, page, layout: z.boolean().optional().describe('Include layout checks (default true)') },
  },
  {
    name: 'render_board',
    title: 'Render board',
    write: false,
    annotations: ro,
    description:
      'Draw a board to check your work: format "svg" returns an SVG image as text (light or dark theme; the whole board, some ids, or a region; scale; capped at maxSize pixels). With view, either format holds only the shapes and connectors a named view of the board shows, at the places of the main view; format "text" returns every shape with its drawn box and every connector, for checking a layout without an image.',
    input: {
      path: bpath,
      page,
      format: z.enum(['svg', 'text']).optional(),
      ids: z.array(z.string()).optional(),
      region: z.object({ x: z.number(), y: z.number(), w: z.number().positive(), h: z.number().positive() }).optional(),
      scale: z.number().min(0.1).max(4).optional(),
      maxSize: z.number().int().min(64).max(4096).optional(),
      theme: z.enum(['light', 'dark']).optional(),
      view: z.string().max(100).optional(),
    },
  },
  {
    name: 'export_board',
    title: 'Export board',
    write: false,
    annotations: ro,
    description:
      'Export a board as text: "mermaid" (a flowchart), "d2" (D2) or "dot" (Graphviz), which hold the code only (positions and styles are dropped and listed in warnings); "canvas" (JSON Canvas, as Obsidian opens it), "drawio" (a .drawio file), "drawio_svg" (an image draw.io can open and edit) "bpmn" (BPMN 2.0 XML: the BPMN kinds, swimlanes as lanes, dashed arrows as message flows or associations) or "excalidraw" (an Excalidraw scene), which keep every shape at its place and size; "structurizr" (Structurizr DSL: the board read as a C4 model, its named views as views); "csv" (one row per shape: id, label, kind, in, tags, data columns; a tree of arrows as a parent column); "sql" (CREATE TABLE for each table shape, foreign keys from connectors labelled with a column); "outline" (an indented Markdown list: each shape under its first parent by arrows); or "svg" (a standalone image with the board source embedded, so opening it in Folio gives the board back). With view, only the shapes a named view of the board shows (front matter board → views).',
    input: {
      path: bpath,
      page,
      format: z.enum(['mermaid', 'd2', 'dot', 'canvas', 'drawio', 'drawio_svg', 'bpmn', 'excalidraw', 'structurizr', 'csv', 'sql', 'outline', 'svg']),
      theme: z.enum(['light', 'dark']).optional(),
      view: z.string().max(100).optional(),
      redact: z.array(z.enum(REDACT)).max(3).optional().describe('Parts to mask: labels, data, notes'),
    },
  },
  {
    name: 'apply_board_ops',
    title: 'Apply board operations',
    write: true,
    annotations: { ...rw, destructiveHint: true },
    description:
      'Change a board with a batch of operations on ids (add, update, remove, connect, update_connector, disconnect, move, align, distribute, tidy, resize, set_parent, lock, set_data, front, back, pin, unpin, layout, collapse, draw, update_drawing, erase, autoshape, add_note, resolve_note, remove_note, set_status, guides, layer, sequence); see get_board_reference. All or nothing: if any op fails nothing is written and the error names the op and the nearest valid ids. Later ops can refer to ids created earlier in the batch. dry_run returns the diff and issues without writing. One batch is one change, one undo step and one entry in the review. The board file is created when it does not exist.',
    input: {
      path: bpath,
      page,
      ops: z
        .array(z.object({ op: z.enum(OP_NAMES.filter((o) => o !== 'restore')) }).passthrough())
        .min(1)
        .max(1000),
      dry_run: z.boolean().optional(),
      base_revision: baseRev,
      force,
      title: oneLineTitle.describe('Title for a new board'),
    },
  },
  {
    name: 'create_flow',
    title: 'Create flow',
    write: true,
    annotations: rw,
    description:
      'Create a laid-out flowchart from steps, optional lanes and transitions; you give no coordinates. steps: [{id?, label, kind? (start, end, process, decision, io, document, data, subprocess, or any shape kind), lane?}]; lanes: names, drawn as swimlanes in order; transitions: [{from, to, label?}]. Writes a new board (replace: true to overwrite an existing one).',
    input: {
      path: bpath,
      title: oneLineTitle,
      direction: z.enum(['LR', 'TB']).optional(),
      steps: z
        .array(
          z.object({
            id: z
              .string()
              .regex(/^[A-Za-z_][\w-]*$/)
              .optional(),
            label: z.string().max(500),
            kind: z.string().optional(),
            lane: z.string().optional(),
          }),
        )
        .min(1)
        .max(500),
      lanes: z.array(z.string().max(100)).max(30).optional(),
      transitions: z
        .array(z.object({ from: z.string(), to: z.string(), label: z.string().max(200).optional() }))
        .max(2000)
        .optional(),
      replace: z.boolean().optional(),
    },
  },
  {
    name: 'create_board',
    title: 'Create board from template',
    write: true,
    annotations: rw,
    description: `Create a board from a starter template, ready to edit with apply_board_ops: ${boardTemplateNames().join(', ')}. Shapes are placed by auto layout. Refuses an existing board unless replace is true.`,
    input: {
      path: bpath,
      template: z.string().max(40),
      title: oneLineTitle,
      replace: z.boolean().optional(),
      force: force.describe('With replace: also replace a board that has locked shapes or layers'),
    },
  },
  {
    name: 'set_layer',
    title: 'Set board layer',
    write: true,
    annotations: rw,
    description:
      'Set a layer of the board: hidden (not drawn or exported), locked (its shapes do not move, resize or go unless force). Both false clears the layer. ids puts those shapes on the layer (their data layer); remove: true deletes the layer and takes its shapes off it.',
    input: {
      path: bpath,
      page,
      name: z
        .string()
        .regex(/^[A-Za-z0-9_-]+$/)
        .max(60),
      hidden: z.boolean().optional(),
      locked: z.boolean().optional(),
      ids: z.array(sid).max(1000).optional(),
      remove: z.boolean().optional(),
      base_revision: baseRev,
      force,
    },
  },
  {
    name: 'set_rules',
    title: 'Set style rules',
    write: true,
    annotations: rw,
    description:
      'Replace the style rules of the board view (the whole list; [] clears): {tag: "critical", style: {fill: "#fdd"}} colours every shape or connector with that tag, {when: {key: "status", op: "=", value: "blocked"}, style: {...}} those whose data matches (key may be connections; op = != > >= < <=). Later rules win. Nothing in the code lines changes, and removing a rule restores the look.',
    input: {
      path: bpath,
      page,
      rules: z
        .array(
          z.object({
            tag: z.string().max(60).optional(),
            when: z.object({ key: z.string().max(60), op: z.enum(['=', '!=', '>', '>=', '<', '<=']), value: z.union([z.string(), z.number()]) }).optional(),
            style: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
          }),
        )
        .max(50),
      base_revision: baseRev,
    },
  },
  {
    name: 'get_board_rules',
    title: 'Get board rules',
    write: false,
    annotations: ro,
    description:
      'The house rules of a board for AI output: its style rules, its layers (hidden, locked, shapes on each), its forbid rules (checked by get_board_issues) and the review status.',
    input: { path: bpath, page },
  },
  {
    name: 'import_diagram',
    title: 'Import diagram',
    write: true,
    annotations: rw,
    description:
      'Import a diagram into a board: Mermaid (a flowchart, or a class, ER, state or sequence diagram), D2, Graphviz DOT, JSON Canvas, a draw.io file (.drawio, plain or compressed, or .drawio.svg), BPMN 2.0 XML (.bpmn; its diagram bounds give the places), Terraform state (terraform.tfstate JSON: a shape for each resource tagged with its type, a connector for each dependency), an Excalidraw scene (freehand becomes pen strokes; the last three keep places and sizes), CSV/TSV (format "csv": one row per shape; an id column is the identity, so a re-import updates rows and never duplicates them; a parent column draws a tree; other columns are data), SQL DDL (CREATE TABLE and foreign keys become ER tables and connectors), an outline (format "outline": an indented Markdown list or a Mermaid mindmap; each item a shape, an arrow from its parent, laid out as a mind map), or an SVG exported by Folio (which carries its board); format is detected when left out, except CSV and TSV, which need format "csv". Constructs a board cannot hold are listed in the report. mode "new" writes a new board; "merge" (default when the board exists) updates shapes with the same ids and connectors with the same =id (or, without one, the same ends in the same order), adds the rest, and keeps positions and styles; "replace" also removes code elements missing from the import. Returns a fidelity report with one line per construct that could not be mapped.',
    input: {
      path: bpath,
      source: z.string().max(500000),
      format: z.enum(['mermaid', 'd2', 'dot', 'canvas', 'drawio', 'bpmn', 'tfstate', 'excalidraw', 'csv', 'sql', 'outline', 'svg']).optional(),
      mode: z.enum(['new', 'merge', 'replace']).optional(),
      base_revision: baseRev,
    },
  },
  {
    name: 'add_shape',
    title: 'Add board shape',
    write: true,
    annotations: rw,
    description: `Add a shape to a board. shape: ${SHAPES.join(', ')}. Leave x and y out to have the shape placed by auto layout. body lines are used by class, interface, table and note shapes. in puts it inside a container.`,
    input: {
      path: bpath,
      id: sid,
      shape: z.string().optional().describe('Defaults to rect'),
      label: z.string().optional(),
      in: z.string().optional(),
      tags,
      data,
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().positive().optional(),
      h: z.number().positive().optional(),
      style,
      body: z.array(z.string().max(500)).max(200).optional(),
      base_revision: baseRev,
    },
  },
  {
    name: 'update_shape',
    title: 'Update board shape',
    write: true,
    annotations: rw,
    description:
      'Change a shape: label, position, size, shape type, container, tags, data, body, lock, or style (a value sets a style key, null removes it), or its id (new_id: connectors, shapes inside it and notes anchored to it follow). Give only what changes. A locked shape does not move unless force is true.',
    input: {
      path: bpath,
      id: sid,
      new_id: z
        .string()
        .regex(/^[A-Za-z_][\w-]*$/)
        .optional(),
      label: z.string().optional(),
      shape: z.string().optional(),
      in: z.string().nullable().optional(),
      tags,
      data,
      x: z.number().optional(),
      y: z.number().optional(),
      w: z.number().positive().optional(),
      h: z.number().positive().optional(),
      style,
      body: z.array(z.string()).optional(),
      locked: z.boolean().optional(),
      base_revision: baseRev,
      force,
    },
  },
  {
    name: 'remove_shape',
    title: 'Remove board shape',
    write: true,
    annotations: { ...rw, destructiveHint: true },
    description: 'Remove a shape and every connector attached to it. Shapes inside it stay, outside any container.',
    input: { path: bpath, id: sid, base_revision: baseRev, force },
  },
  {
    name: 'connect',
    title: 'Connect board shapes',
    write: true,
    annotations: rw,
    description: `Add a connector between two shapes that exist on the board. op: ${Object.keys(ARROWS).join('  ')}. fromPort and toPort pick a side (top, right, bottom, left). id names the connector (=id in the file).`,
    input: {
      path: bpath,
      from: sid,
      to: sid,
      op: z.enum(Object.keys(ARROWS)).optional().describe('Defaults to ->'),
      label: z.string().optional(),
      id: cid.optional(),
      fromPort: port.optional(),
      toPort: port.optional(),
      style,
      base_revision: baseRev,
    },
  },
  {
    name: 'update_connector',
    title: 'Update board connector',
    write: true,
    annotations: rw,
    description:
      'Change a connector, named by id or by from and to (index picks one of several): label, operator, ports, style (route, stroke, width), data, waypoints (via: [[x,y], …], null clears them), the label place along the line (labelAt 0 to 1), ports (a side, or a point of the shape as fractions 0.25,1), start and end labels (data startLabel, endLabel), looks (style: jumps and flow are on/off, underline for the label), reverse, reconnect an end (new_from, new_to), or give it an id.',
    input: {
      path: bpath,
      id: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      index: z.number().int().min(0).optional(),
      label: z.string().optional(),
      op: z.enum(Object.keys(ARROWS)).optional(),
      fromPort: port.nullable().optional(),
      toPort: port.nullable().optional(),
      style,
      data,
      reverse: z.boolean().optional(),
      new_id: z.string().optional(),
      new_from: sid.optional(),
      new_to: sid.optional(),
      via: z
        .array(z.tuple([z.number(), z.number()]))
        .max(50)
        .nullable()
        .optional(),
      labelAt: z
        .number()
        .min(0)
        .max(1)
        .nullable()
        .optional()
        .describe('How far along the connector its label sits, 0 (start) to 1 (end); null puts it back in the middle'),
      base_revision: baseRev,
    },
  },
  {
    name: 'disconnect',
    title: 'Remove board connector',
    write: true,
    annotations: { ...rw, destructiveHint: true },
    description: 'Remove the connector(s) from one shape to another, or one connector by id.',
    input: { path: bpath, from: sid.optional(), to: sid.optional(), id: z.string().optional(), base_revision: baseRev },
  },
  {
    name: 'add_note',
    title: 'Add board note',
    write: true,
    annotations: rw,
    description:
      'Add a note under the board (## Notes): a comment, question, task (with owner) or decision, anchored to the shapes or connectors it is about (on: ids). The canvas marks those shapes. kind: note (default), question, task, decision, open.',
    input: {
      path: bpath,
      text: z
        .string()
        .min(1)
        .max(2000)
        .regex(/^[^\r\n]*$/, 'A note is one line'),
      on: z.array(z.string()).max(50).optional(),
      kind: z.enum(['note', 'question', 'task', 'decision', 'open']).optional(),
      owner: z
        .string()
        .regex(/^[\w.-]+$/)
        .optional()
        .describe('Written as @owner in the note'),
      base_revision: baseRev,
    },
  },
  {
    name: 'resolve_note',
    title: 'Resolve board note',
    write: true,
    annotations: rw,
    description: 'Mark a note under the board done (note: its number, 1 for the first, as get_board lists them); resolved: false opens it again.',
    input: { path: bpath, note: z.number().int().min(1), resolved: z.boolean().optional(), base_revision: baseRev },
  },
  {
    name: 'set_status',
    title: 'Set board status',
    write: true,
    annotations: rw,
    description:
      'Set the review status of shapes (ids; written as their data status) or, without ids, of the whole board (front matter). status: Draft, In review, Approved, Blocked, or null to clear it.',
    input: {
      path: bpath,
      ids: z.array(sid).max(500).optional(),
      status: z.enum(['Draft', 'In review', 'Approved', 'Blocked']).nullable(),
      base_revision: baseRev,
    },
  },
  {
    name: 'diff_board_versions',
    title: 'Diff board versions',
    write: false,
    annotations: ro,
    description:
      'What changed on a board between two versions, as a list of changes (added, removed, moved, resized, relabelled, status, changed; connected, disconnected, connector; notes; board status) and a one-paragraph summary. from and to: "current" (default for to), a version id from list_versions, a revision you read, or git:<commit> (git:HEAD for the last commit).',
    input: { path: bpath, from: z.string(), to: z.string().optional() },
  },
  {
    name: 'align_shapes',
    title: 'Align shapes',
    write: true,
    annotations: rw,
    description:
      'Line up two or more placed shapes by an edge or their centres: to left, center, right, top, middle or bottom. Locked shapes and shapes with no position yet are refused (lay the board out first).',
    input: {
      path: bpath,
      ids: z.array(z.string()).min(2).max(500),
      to: z.enum(['left', 'center', 'right', 'top', 'middle', 'bottom']),
      base_revision: baseRev,
    },
  },
  {
    name: 'distribute_shapes',
    title: 'Distribute shapes',
    write: true,
    annotations: rw,
    description:
      'Space two or more placed shapes evenly along an axis (horizontal or vertical), inside the span they take; with gap, that many pixels apart from the first one on.',
    input: {
      path: bpath,
      ids: z.array(z.string()).min(2).max(500),
      axis: z.enum(['horizontal', 'vertical']).optional(),
      gap: z.number().min(0).max(5000).optional(),
      base_revision: baseRev,
    },
  },
  {
    name: 'tidy_board',
    title: 'Tidy board',
    write: true,
    annotations: rw,
    description:
      'Snap placed shapes to the 10 px grid and line up the ones whose centres nearly line up (within 12 px), for a hand-drawn board that looks a little off. Locked, unplaced and container shapes stay; ids limits it.',
    input: { path: bpath, ids: z.array(z.string()).max(1000).optional(), base_revision: baseRev },
  },
  {
    name: 'layout_board',
    title: 'Lay out board',
    write: true,
    annotations: rw,
    description:
      'Lay a board out with an engine (dagre, elk, tree, org, radial, mindmap, circle, grid; route only re-routes the connectors) in a direction, and pin the result. scope all (default) lays out everything and records the engine; scope auto places only the shapes without a position (with elk, among the pinned ones) and leaves every other shape where it is; container lays out only what is in that container, inside it. dirs gives containers their own direction (elk only). preview: true writes nothing and returns each shape that would move (from, to) and the diff; send the same call without it to apply. pin and unpin (ids), given alone, only pin shapes where they are drawn or hand them back to auto layout. Locked shapes stay unless force is true.',
    input: {
      path: bpath,
      engine: z.enum(['dagre', 'elk', 'tree', 'org', 'radial', 'mindmap', 'circle', 'grid', 'route']).optional(),
      dir: z.enum(['LR', 'TB', 'RL', 'BT']).optional(),
      scope: z.enum(['all', 'auto']).optional(),
      container: z.string().optional().describe('Lay out only the shapes in this container'),
      dirs: z
        .record(z.string(), z.enum(['LR', 'TB', 'RL', 'BT']))
        .optional()
        .describe('Container id to its own direction (elk)'),
      preview: z.boolean().optional(),
      pin: z.array(z.string()).max(1000).optional(),
      unpin: z.array(z.string()).max(1000).optional(),
      base_revision: baseRev,
      force,
    },
  },
  {
    name: 'get_frames',
    title: 'Get frames',
    write: false,
    annotations: ro,
    description: 'List the frames of a board (frame shapes, in board order) with their label, box and the shapes directly in each.',
    input: { path: bpath },
  },
  {
    name: 'set_frames',
    title: 'Set frames',
    write: true,
    annotations: rw,
    description:
      'Put shapes into frames in one reviewable change: for each frame, its id, an optional label and the ids that go in it. A missing frame is made; a shape named in two frames is refused. Shapes keep their places; frames that are new are laid out around them.',
    input: {
      path: bpath,
      frames: z
        .array(z.object({ id: z.string(), label: z.string().max(200).optional(), ids: z.array(z.string()).max(1000) }))
        .min(1)
        .max(100),
      base_revision: baseRev,
    },
  },
  {
    name: 'check_board_consistency',
    title: 'Check board consistency',
    write: false,
    annotations: ro,
    description:
      "Check a board against the folder around it: links from the board (in its text, labels, member lines and data) to a page, heading, sheet or another board's shape that is not there; links in other notes that name a shape this board does not have; and shapes that name source paths ({src: services/orders}) that are gone or changed after the board was last edited (git times in a repository).",
    input: { path: bpath },
  },
  {
    name: 'auto_layout_board',
    title: 'Auto-layout board',
    write: true,
    annotations: rw,
    description:
      'Lay out a board with dagre and pin the result, so a later library upgrade never moves it. By default only the shapes that have no position yet are placed (to the right of the rest) and pinned; all: true lays out everything and records the engine and its version. Locked shapes stay unless force is true.',
    input: { path: bpath, dir: z.enum(['LR', 'TB', 'RL', 'BT']).optional(), all: z.boolean().optional(), base_revision: baseRev, force },
  },
];
export const SHEET_TOOLS = [
  { name: 'set_cells', title: 'Set sheet cells', write: true, annotations: rw,
    description: 'Set cells of a .sheet.md sheet by A1 address, e.g. {"A1": "Name", "B2": 12.5, "C2": "=B2*2"}. Text starting with = is a formula; null or "" clears a cell. The grid grows as needed. Other cells and other sheets are untouched.',
    input: { path: spath, sheet: z.string().optional().describe('Sheet name; the first sheet when omitted'), cells: z.record(z.string(), cellValue) } },
  { name: 'add_sheet', title: 'Add sheet', write: true, annotations: rw,
    description: 'Add a sheet (a table under a ## heading) to a .sheet.md note, creating the note when it does not exist. rows[0] is the header row.',
    input: { path: spath, name: z.string().min(1).max(60), rows: z.array(z.array(cellValue).max(MAX_COLS)).max(MAX_ROWS).optional() } },
];
export const BOARD_SHEET_TOOLS = [...BOARD_TOOLS, ...SHEET_TOOLS];

const NAMES = new Set(BOARD_SHEET_TOOLS.map((t) => t.name));
export const isBoardSheetTool = (name) => NAMES.has(name);

const need = (p, re, what) => { if (!re.test(p)) throw new Error(`This tool works on ${what}.`); };
// a CRLF sheet is edited as LF and written back as CRLF, so untouched lines keep their endings (boards keep them natively)
const lf = (t) => ({ text: t.replace(/\r\n/g, '\n'), back: (x) => (t.includes('\r\n') ? x.replace(/\r?\n/g, '\r\n') : x) });
const cellText = (v) => (v === null || v === undefined ? '' : String(v));

/* ---------- boards ---------- */
// texts this process has seen, by revision, so a stale write can list what changed since the client read the board
const seen = new Map();
function remember(text) { const r = revisionOf(text); seen.delete(r); seen.set(r, text); while (seen.size > 64) seen.delete(seen.keys().next().value); return r; }
/** a Mermaid, PlantUML or Excalidraw board is text, not shapes: no board tool reads, merges into or replaces it */
function refuseDiagram(path, text) {
  const kind = text == null ? null : diagramKind(text);
  if (kind === 'excalidraw') throw new Error(`${path} is an Excalidraw board: its drawing is the JSON scene in its \`\`\`excalidraw block, not board shapes. The board tools work on visual boards only; read and edit this note with the note tools instead.`);
  if (kind) throw new Error(`${path} is a ${kind === 'plantuml' ? 'PlantUML' : 'Mermaid'} board: its diagram is the text of its \`\`\`${kind} block, not shapes. The board tools work on visual boards only; read and edit this note with the note tools instead.`);
}
async function readBoard(notes, path, { create = false } = {}) {
  need(path, /\.board\.md$/i, '.board.md notes');
  let text;
  try { text = await notes.read(path); } catch (e) { if (!create) throw e; text = null; }
  refuseDiagram(path, text);
  return text;
}
// the board a call works on: one page of the file (the first when no page is named); a page is a board file of its own (board-pages.js)
const pageOf = pageSlice;
const issueKey = (i) => `${i.code}|${i.message}`;
function lineStats(a, b) {
  const x = a.split('\n'), y = b.split('\n'); let s = 0; while (s < x.length && s < y.length && x[s] === y[s]) s++;
  let e = 0; while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++;
  return { removed: x.length - s - e, added: y.length - s - e };
}
function hint(after, created, issues) {
  const auto = after.nodes.filter((n) => n.auto && created.includes(n.id)).length;
  const parts = [];
  if (issues.length) parts.push(`${issues.length} new issue${issues.length === 1 ? '' : 's'} listed in issues; get_board_issues shows them all`);
  if (auto) parts.push(`${auto} new shape${auto === 1 ? ' is' : 's are'} placed by auto layout when drawn; render_board shows the picture, auto_layout_board pins a layout`);
  return parts.join('. ') || 'render_board shows the result';
}

/**
 * Run a batch on a board and write it: transactional, line-preserving, guarded by base_revision.
 * `make(model, doc)` returns the ops (it may throw for input errors).
 */
/** the shapes whose place or size a batch changes: where each was (null: drawn by auto layout) and where it ends */
function movesOf(before, after) {
  const was = new Map(before.nodes.map((n) => [n.id, n])), out = [];
  for (const n of after.nodes) {
    const b = was.get(n.id); if (!b) continue;
    if (n.x == null || n.auto) { // handed back to auto layout, or only resized while auto
      const sz = b.w !== n.w || b.h !== n.h ? { size: [n.w, n.h] } : {};
      if (b.x != null && !b.auto) out.push({ id: n.id, from: [b.x, b.y], to: null, ...sz }); else if (sz.size) out.push({ id: n.id, from: null, to: null, ...sz });
      continue;
    }
    const from = b.x == null || b.auto ? null : [b.x, b.y];
    if (from && from[0] === n.x && from[1] === n.y && b.w === n.w && b.h === n.h) continue;
    out.push({ id: n.id, from, to: [n.x, n.y], ...(b.w !== n.w || b.h !== n.h ? { size: [n.w, n.h] } : {}) });
  }
  return out;
}
async function boardWriteNow(notes, a, wrote, verb, make, { create = false, title = '', dryRun = false, force: forceOps = false } = {}) {
  let whole = await readBoard(notes, a.path, { create });
  const fresh = whole == null;
  if (fresh) whole = `# ${oneLine(title) || a.path.split('/').pop().replace(/\.board\.md$/i, '')}\n\n\`\`\`board\n\`\`\`\n`;
  const slice = pageOf(whole, a.page), text = slice.text; // captured before any await below
  if (a.base_revision && !fresh) {
    const cur = revisionOf(whole);
    if (cur !== a.base_revision) {
      const base = seen.get(a.base_revision);
      let changes = null; try { if (base) changes = summarize(boardModel(parseBoardDoc(pageOf(base, a.page).text)), boardModel(parseBoardDoc(text))); } catch { /* the page is not in the older text */ }
      remember(whole);
      throw new Error(`Conflict: ${a.path} changed since revision ${a.base_revision} (now ${cur}); nothing was written.${changes ? ` Changed since then: ${JSON.stringify(changes)}.` : ' Read the board again.'} Re-read it and retry with base_revision ${cur}.`);
    }
  }
  const doc = parseBoardDoc(text);
  // the first page holds the front matter: a file from a newer Folio is read-only on every page
  const head = slice.i ? parseBoardDoc(slice.pages[0].text) : doc;
  if (head.readOnly) throw new Error(`${a.path} was written by a newer version of Folio (format version ${head.settings.version}); it is read-only here.`);
  if (doc.bo >= 0 && !doc.hasBlock) throw new Error(`${a.path} has a board block without its closing \`\`\`; fix it with edit_note first.`);
  const before = boardModel(doc);
  let res;
  try { const ops = await make(before, doc); await loadEnginesFor(ops); res = applyOps(before, ops, { force: forceOps || !!a.force }); }
  catch (e) { if (e instanceof BoardOpError) throw new Error(e.message); throw e; }
  const outPage = writeBoardDoc(doc, res.model), out = slice.join(outPage);
  // a change that writes outside the page (the board status goes to the front matter, which only the first page has) would turn the heading into something else
  if (slice.i) {
    const back = splitPages(out);
    if (back.length !== slice.pages.length || back.some((p, k) => p.text !== (k === slice.i ? outPage : slice.pages[k].text)))
      throw new Error(
        `This change cannot be written on page “${slice.pages[slice.i].name}”: board-wide settings such as the status belong to the first page; make it there.`,
      );
  }
  const afterDoc = parseBoardDoc(outPage), after = boardModel(afterDoc);
  const was = new Set(boardIssues(doc, before).map(issueKey));
  const issues = boardIssues(afterDoc, after).filter((i) => !was.has(issueKey(i)));
  const result = { changes: summarize(before, after), ...(dryRun ? { moves: movesOf(before, after) } : {}), created: res.created, lines: lineStats(text, outPage), issues, next: hint(after, res.created, issues) };
  if (doc.errors.some((e) => !e.soft)) result.kept = `${doc.errors.filter((e) => !e.soft).length} unreadable line(s) were kept as they are`;
  if (dryRun) return { dry_run: true, revision: revisionOf(whole), wouldWrite: out !== whole, diff: out === whole ? '' : createPatch(a.path, text, outPage, 'now', 'after', { context: 2 }), ...result };
  if (out === whole && !fresh) return { message: `Nothing changed in ${a.path}.`, revision: remember(whole), ...result };
  // compare and swap: the batch was computed from `text`; if the file changed meanwhile (the person saved, another
  // client wrote), nothing is written. A new board is written with overwrite: false, which refuses one made meanwhile.
  if (!fresh) {
    const now = await readBoard(notes, a.path);
    if (now !== whole) { remember(now); throw new Error(`Conflict: ${a.path} changed while this change was being made (now revision ${revisionOf(now)}); nothing was written. Read the board again and retry.`); }
  }
  const message = await wrote(await notes.write(a.path, out, fresh ? { overwrite: false } : undefined), verb);
  return { message, revision: remember(out), ...result };
}
const boardWrite = (notes, a, wrote, verb, make, opts = {}) => (opts.dryRun ? boardWriteNow(notes, a, wrote, verb, make, opts) : lockedWrite(a.path, () => boardWriteNow(notes, a, wrote, verb, make, opts)));
// one board write at a time per file, so two calls cannot both pass the check above and then both write
const boardLocks = new Map();
function lockedWrite(path, fn) {
  const prev = boardLocks.get(path) || Promise.resolve();
  const run = prev.catch(() => {}).then(fn);
  const tail = run.catch(() => {});
  boardLocks.set(path, tail);
  tail.then(() => { if (boardLocks.get(path) === tail) boardLocks.delete(path); });
  return run;
}
const single = (fn) => async (...args) => { try { return await fn(...args); } catch (e) { throw new Error(String(e.message).replace(/^op \d+ \([\w_]+\): /, '')); } };
function scopeModel(model, a) {
  let keep = null;
  if (a.ids?.length) keep = new Set(a.ids);
  if (a.tag) { const t = a.tag.replace(/^#/, ''); keep = new Set(model.nodes.filter((n) => (n.tags || []).includes(t)).map((n) => n.id)); }
  if (a.around) {
    keep = new Set([a.around]);
    // one hop per step of depth: the next ring is built from the previous one only
    let ring = new Set([a.around]);
    for (let d = 0; d < (a.depth || 1); d++) {
      const next = new Set();
      for (const e of model.edges) { if (ring.has(e.from) && !keep.has(e.to)) next.add(e.to); if (ring.has(e.to) && !keep.has(e.from)) next.add(e.from); }
      for (const id of next) keep.add(id);
      ring = next;
    }
  }
  if (!keep) return model;
  return { ...model, nodes: model.nodes.filter((n) => keep.has(n.id)), edges: model.edges.filter((e) => keep.has(e.from) || keep.has(e.to)) };
}
const KIND_ALIASES = { start: 'terminator', end: 'terminator', process: 'rect', step: 'rect', decision: 'diamond', io: 'parallelogram', input: 'parallelogram', output: 'parallelogram', data: 'cylinder', database: 'cylinder', subprocess: 'predefined' };
/** create_flow: steps placed by dagre for order, then by lane; lanes become swimlanes around their steps */
function flowOps(a) {
  const dir = a.direction || 'LR';
  const probe = { nodes: [], edges: [] };
  const ids = new Map();
  const steps = a.steps.map((s) => {
    const kind = KIND_ALIASES[s.kind] || s.kind || 'rect';
    if (!SHAPES.includes(kind)) { const near = nearest(s.kind, [...Object.keys(KIND_ALIASES), ...SHAPES]); throw new Error(`Step "${s.label}" has an unknown kind "${s.kind}"${near.length ? `; did you mean ${near.join(', ')}?` : ''} (list_shape_kinds lists them)`); }
    const id = s.id || makeId(probe, s.label);
    if (ids.has(id)) throw new Error(`Two steps have the id ${id}`);
    ids.set(id, s); probe.nodes.push({ id });
    return { ...s, id, kind };
  });
  const lanes = [...(a.lanes || [])];
  { const seenLane = new Set(); for (const l of lanes) { const k = l.trim().toLowerCase(); if (!k) throw new Error('A lane needs a name'); if (seenLane.has(k)) throw new Error(`Two lanes are named "${l}"; each lane needs its own name`); seenLane.add(k); } }
  for (const s of steps) if (s.lane && !lanes.includes(s.lane)) lanes.push(s.lane);
  const byLabel = new Map(steps.map((s) => [s.label.toLowerCase(), s.id]));
  const ref = (x) => { if (ids.has(x)) return x; const l = byLabel.get(String(x).toLowerCase()); if (l) return l; throw new Error(`A transition names "${x}", which is not a step id or label`); };
  const trans = (a.transitions || []).map((t) => ({ ...t, from: ref(t.from), to: ref(t.to) }));
  // order with dagre, ignoring lanes
  const model = { nodes: steps.map((s) => { const n = { id: s.id, shape: SHAPES.includes(s.kind) ? s.kind : 'rect', label: s.label, body: [], style: {}, x: null, y: null }; [n.w, n.h] = sizeOf(n.shape); return n; }), edges: trans.map((t) => ({ from: t.from, to: t.to })) };
  autoLayout(model, { dir, all: true });
  const H = dir === 'LR'; // lanes are rows when the flow runs left to right, columns when it runs top to bottom
  const ops = [];
  if (!lanes.length) {
    for (const n of model.nodes) ops.push({ op: 'add', id: n.id, kind: n.shape, label: n.label, x: n.x, y: n.y });
  } else {
    const main = (n) => (H ? n.x : n.y), cross = (n) => (H ? n.h : n.w), span = (n) => (H ? n.w : n.h);
    const laneOf = (id) => steps.find((s) => s.id === id).lane || lanes[0];
    const gap = 30, pad = 30, head = 50;
    let offset = 40;
    const minMain = Math.min(...model.nodes.map(main)), maxMain = Math.max(...model.nodes.map((n) => main(n) + span(n)));
    const laneBoxes = [];
    for (const lane of lanes) {
      const ns = model.nodes.filter((n) => laneOf(n.id) === lane).sort((p, q) => main(p) - main(q));
      // rows inside the lane: a step goes in the first row where it does not overlap along the flow
      const rows = [];
      for (const n of ns) { let r = rows.findIndex((row) => row.every((o) => main(o) + span(o) + 20 <= main(n) || main(n) + span(n) + 20 <= main(o))); if (r < 0) { rows.push([]); r = rows.length - 1; } rows[r].push(n); n._row = r; }
      const rowSize = Math.max(60, ...ns.map(cross));
      const size = pad * 2 + Math.max(1, rows.length) * rowSize + Math.max(0, rows.length - 1) * gap;
      for (const n of ns) { const c = offset + pad + n._row * (rowSize + gap) + (rowSize - cross(n)) / 2; if (H) n.y = Math.round(c / 10) * 10; else n.x = Math.round(c / 10) * 10; }
      laneBoxes.push({ lane, offset, size });
      offset += size;
    }
    laneBoxes.forEach((b, i) => {
      const id = makeId({ nodes: [...probe.nodes, ...laneBoxes.slice(0, i).map((x) => ({ id: x.id }))], edges: [] }, 'lane-' + b.lane); b.id = id;
      const box = H ? { x: minMain - head - 20, y: b.offset, w: maxMain - minMain + head + 60, h: b.size } : { x: b.offset, y: minMain - head - 20, w: b.size, h: maxMain - minMain + head + 60 };
      ops.push({ op: 'add', id, kind: 'swimlane', label: b.lane, ...box });
    });
    for (const n of model.nodes) ops.push({ op: 'add', id: n.id, kind: n.shape, label: n.label, in: laneBoxes.find((b) => b.lane === laneOf(n.id)).id, x: n.x, y: n.y });
  }
  for (const t of trans) ops.push({ op: 'connect', from: t.from, to: t.to, ...(t.label ? { label: t.label } : {}) });
  return { ops, dir };
}
const sizeOf = (shape) => defaultSize(shape).map((v, i) => v || (i ? 60 : 120));

const MAX_BOARDS = 200, MAX_BYTES = 20 * 1024 * 1024;
/** find_shapes over every board of the folder: bounded in boards and bytes, paginated, every hit with its path (and page) */
async function folderFind(notes, a) {
  const listed = notes.notePaths ? await notes.notePaths() : { paths: await notes.allFiles(), capped: false };
  const files = listed.paths.filter((p) => /\.board\.md$/i.test(p)).sort();
  const limit = a.limit || 50, offset = a.offset || 0, hits = [];
  let scanned = 0, bytes = 0, stoppedBy = listed.capped ? 'folder listing' : null;
  for (const path of files) {
    if (scanned >= MAX_BOARDS) { stoppedBy = `${MAX_BOARDS} boards`; break; }
    let text; try { text = await notes.read(path); } catch { continue; }
    bytes += Buffer.byteLength(text, 'utf8'); if (bytes > MAX_BYTES) { stoppedBy = '20 MB of boards'; break; }
    scanned++;
    if (diagramKind(text)) continue; // text diagrams have no shapes to find
    const pages = splitPages(text);
    for (const pg of pages) {
      let model; try { model = boardModel(parseBoardDoc(pg.text)); } catch { continue; }
      for (const n of findShapes(model, a)) hits.push({ path, ...(pages.length > 1 ? { page: pageLabel(pg) } : {}), id: n.id, kind: n.shape, label: n.label, in: n.parent || null, tags: n.tags, data: n.data });
    }
  }
  const total = hits.length;
  return {
    scope: 'folder',
    boards: scanned,
    total,
    offset,
    limit,
    shapes: hits.slice(offset, offset + limit),
    ...(offset + limit < total ? { next_offset: offset + limit } : {}),
    ...(stoppedBy ? { partial: true, note: `Search stopped at ${stoppedBy}; boards after that were not read. Narrow the filters.` } : {}),
  };
}

export async function runBoardSheetTool(notes, name, a, wrote, { textAt } = {}) {
  switch (name) {
    case 'add_note':
      return single(boardWrite)(notes, a, wrote, 'Added a note to', () => [{ op: 'add_note', text: a.text, on: a.on || [], kind: a.kind, owner: a.owner }]);
    case 'resolve_note':
      return single(boardWrite)(notes, a, wrote, a.resolved === false ? 'Reopened a note in' : 'Resolved a note in', () => [
        { op: 'resolve_note', note: a.note, resolved: a.resolved },
      ]);
    case 'set_status':
      return single(boardWrite)(notes, a, wrote, 'Set the status in', () => [{ op: 'set_status', ...(a.ids?.length ? { id: a.ids } : {}), status: a.status }]);
    case 'diff_board_versions': {
      need(a.path, /\.board\.md$/i, '.board.md notes');
      const at = async (ref) =>
        ref && seen.has(ref)
          ? seen.get(ref)
          : textAt
            ? textAt(a.path, ref)
            : ref && ref !== 'current'
              ? Promise.reject(new Error('Versions are not available.'))
              : notes.read(a.path);
      const [x, y] = [await at(a.from), await at(a.to || 'current')];
      refuseDiagram(a.path, x);
      refuseDiagram(a.path, y);
      const { changes, summary } = diffBoards(boardModel(parseBoardDoc(x)), boardModel(parseBoardDoc(y)));
      return { path: a.path, from: a.from, to: a.to || 'current', identical: x === y, count: changes.length, summary, changes };
    }
    case 'get_board_reference':
      return REFERENCE;
    case 'set_layer':
      return single(boardWrite)(notes, a, wrote, 'Set a layer in', (m) => {
        const ops = [];
        if (a.ids?.length && !a.force && layerState(m, a.name)?.locked)
          throw new Error(`layer ${a.name} is locked; unlock it first, or pass force: true to change its shapes`);
        if (a.ids?.length && a.remove) throw new Error('Give ids to put shapes on the layer, or remove: true to delete it, not both');
        for (const id of a.ids || []) ops.push({ op: 'set_data', id, data: { layer: a.name } });
        ops.push({
          op: 'layer',
          name: a.name,
          ...(a.hidden != null ? { hidden: a.hidden } : {}),
          ...(a.locked != null ? { locked: a.locked } : {}),
          ...(a.remove ? { remove: true } : {}),
        });
        return ops;
      });
    case 'set_rules':
      return single(boardWrite)(notes, a, wrote, 'Set the style rules in', () => [
        {
          op: 'rules',
          rules: a.rules.map((r) => {
            if (!!r.tag === !!r.when) throw new Error('A rule has either tag or when, not both and not neither');
            return r.when ? { when: r.when, style: r.style } : { tag: r.tag, style: r.style };
          }),
        },
      ]);
    case 'get_board_rules': {
      const whole = await readBoard(notes, a.path),
        slice = pageOf(whole, a.page),
        doc = parseBoardDoc(slice.text),
        model = boardModel(doc);
      const names = layerNames(model);
      return {
        revision: remember(whole),
        rules: model.rules || [],
        layers: [...names]
          .sort()
          .map((name) => ({
            name,
            hidden: !!model.layers?.[name]?.hidden,
            locked: !!model.layers?.[name]?.locked,
            shapes: model.nodes.filter((n) => layerOf(n) === name).map((n) => n.id),
          })),
        forbid: model.forbids || [],
        status: (slice.i ? parseBoardDoc(slice.pages[0].text).settings : doc.settings).status ?? null,
      };
    }
    case 'create_board': {
      need(a.path, /\.board\.md$/i, '.board.md notes');
      const t = Object.hasOwn(BOARD_TEMPLATES, a.template) ? BOARD_TEMPLATES[a.template] : null;
      if (!t) {
        const near = nearest(a.template, boardTemplateNames());
        throw new Error(`No template "${a.template}"; templates: ${boardTemplateNames().join(', ')}${near.length ? `; did you mean ${near.join(', ')}?` : ''}`);
      }
      let old = null;
      try {
        old = await notes.read(a.path);
      } catch {
        old = null;
      }
      refuseDiagram(a.path, old);
      const exists = old != null;
      if (exists && !a.replace) throw new Error(`${a.path} exists; pass replace: true to overwrite it, or use apply_board_ops to add to it.`);
      if (exists && parseBoardDoc(old).readOnly)
        throw new Error(
          `${a.path} was written by a newer version of Folio (format version ${parseBoardDoc(old).settings.version}); it is read-only here and is not replaced.`,
        );
      // replacing is a rewrite of the whole file: nothing locked may be lost, in any page, unless force
      if (exists && !a.force)
        for (const pg of splitPages(old)) {
          const om = boardModel(parseBoardDoc(pg.text));
          const lockedShape = om.nodes.find((n) => isLocked(om, n)),
            lockedLayer = Object.entries(om.layers || {}).find(([, l]) => l.locked),
            lockedDrawing = (om.drawings || []).find((d) => d.locked);
          if (lockedShape || lockedLayer || lockedDrawing)
            throw new Error(
              `${a.path} has ${lockedShape ? `a locked shape (${lockedShape.id})` : lockedLayer ? `a locked layer (${lockedLayer[0]})` : `a locked drawing (${lockedDrawing.id})`}; replace would remove it. Unlock it, or pass force: true`,
            );
        }
      const fm = `---\nboard: { version: 1, direction: ${t.direction} }\n---\n\n# ${oneLine(a.title) || t.title}\n\n\`\`\`board\n\`\`\`\n`;
      const doc = parseBoardDoc(fm),
        res = applyOps(boardModel(doc), JSON.parse(JSON.stringify(t.ops)));
      const out = writeBoardDoc(doc, res.model);
      const afterDoc = parseBoardDoc(out),
        issues = boardIssues(afterDoc, boardModel(afterDoc));
      const message = await wrote(await notes.write(a.path, out, exists ? { expect: old } : { overwrite: false }), exists ? 'Replaced' : 'Created'); // expect: refuses the write when the board changed since it was checked
      return {
        message,
        template: a.template,
        revision: remember(out),
        created: res.created,
        issues,
        next: 'apply_board_ops changes it; render_board shows it',
      };
    }
    case 'list_shape_kinds': {
      const q = a.query?.toLowerCase();
      const libs = LIBRARY.map(([lib, list]) => ({
        library: lib,
        kinds: list
          .filter(([k, n]) => !q || k.includes(q) || n.toLowerCase().includes(q) || lib.toLowerCase().includes(q))
          .map(([kind, label]) => ({ kind, label, ...(CONTAINERS.includes(kind) ? { container: true } : {}) })),
      })).filter((l) => l.kinds.length);
      return {
        libraries: libs,
        icons: iconNames().filter((i) => !q || i.includes(q) || 'icon'.includes(q)),
        connectors: Object.entries(ARROWS).map(([op, k]) => ({ op, line: k.line, start: k.start || null, end: k.end || null })),
      };
    }
    case 'get_board':
    case 'describe_board':
    case 'find_shapes':
    case 'get_board_issues':
    case 'render_board':
    case 'export_board': {
      if (name === 'find_shapes' && a.scope === 'folder') return folderFind(notes, a);
      if (!a.path) throw new Error('Give the path of a .board.md note' + (name === 'find_shapes' ? ', or scope "folder" to search every board' : ''));
      const whole = await readBoard(notes, a.path),
        slice = pageOf(whole, a.page),
        text = slice.text;
      const doc = parseBoardDoc(text),
        revision = remember(whole);
      let model = boardModel(doc);
      // a named view (front matter board → views): the shapes it shows, with their containers and connectors
      let viewFilter = null;
      if (a.view != null && (name === 'render_board' || name === 'export_board')) {
        const views = doc.settings.views && typeof doc.settings.views === 'object' ? doc.settings.views : {};
        if (!Object.hasOwn(views, a.view) || typeof views[a.view] !== 'string')
          throw new Error(
            `No view “${a.view}” on this board${Object.keys(views).length ? `; its views: ${Object.keys(views).join(', ')}` : ' (views are named in the front matter: board → views → name: filter)'}`,
          );
        viewFilter = views[a.view];
        // laid out whole first: the view shows its shapes at the main view's places
        const whole = { ...model, nodes: model.nodes.map((n) => ({ ...n })) };
        autoLayout(whole);
        model = viewModel(whole, viewFilter);
      }
      // an image of a view carries no source: the full board would give the hidden shapes back
      const redact = name === 'export_board' && a.redact?.length ? a.redact : null;
      if (redact) model = redactModel(model, redact);
      const embedded = viewFilter == null && !redact ? (slice.i ? text.replace(/^## Page:.*\r?\n?/, '') : text) : undefined; // a later page is embedded as a board of its own, without its heading
      if (name === 'describe_board') return describeBoard(model) + `\n(revision ${revision})`;
      if (name === 'find_shapes')
        return {
          revision,
          shapes: findShapes(model, a).map((n) => ({ id: n.id, kind: n.shape, label: n.label, in: n.parent || null, tags: n.tags, data: n.data })),
        };
      if (name === 'get_board_issues') {
        const issues = boardIssues(slice.i && !doc.title ? { ...doc, title: parseBoardDoc(slice.pages[0].text).title } : doc, model, {
          layout: a.layout !== false,
        });
        return { revision, count: issues.length, issues };
      }
      if (name === 'export_board') {
        if (a.format === 'structurizr') {
          const r = boardToStructurizr(model, { title: redact ? model.title : doc.title, views: a.view != null || redact ? {} : doc.settings.views || {} });
          return { format: a.format, text: r.text, warnings: r.warnings };
        }
        const writer = {
          outline: boardToOutline,
          csv: boardToCsv,
          sql: boardToSql,
          mermaid: boardToMermaid,
          d2: boardToD2,
          dot: boardToDot,
          canvas: boardToCanvas,
          drawio: boardToDrawio,
          bpmn: boardToBpmn,
          excalidraw: boardToExcalidraw,
        }[a.format];
        if (writer) {
          const r = writer(model);
          return { format: a.format, text: r.text, warnings: r.warnings };
        }
        if (a.format === 'drawio_svg') {
          const r = boardToDrawio(model);
          return {
            format: a.format,
            svg: drawioSvg(renderBoardSvg(model, { theme: a.theme, source: embedded, title: redact ? model.title : doc.title }), r.text),
            warnings: r.warnings,
          };
        }
        return { format: 'svg', svg: renderBoardSvg(model, { theme: a.theme, source: embedded, title: redact ? model.title : doc.title }) };
      }
      const drawn = { ...model, nodes: model.nodes.map((n) => ({ ...n })) };
      if (viewFilter == null) autoLayout(drawn); // a view was laid out whole
      if (name === 'render_board') {
        if (a.format === 'text')
          return {
            revision,
            shapes: drawn.nodes
              .filter((n) => !a.ids || a.ids.includes(n.id))
              .map((n) => ({ id: n.id, kind: n.shape, label: n.label, box: [n.x, n.y, n.w, n.h], auto: !!n.auto, in: n.parent || null })),
            connectors: model.edges
              .filter((e) => !a.ids || (a.ids.includes(e.from) && a.ids.includes(e.to)))
              .map((e) => `${e.from} ${e.op} ${e.to}${e.label ? ` "${e.label}"` : ''}`),
          };
        return renderBoardSvg(drawn, {
          theme: a.theme,
          ids: a.ids,
          region: a.region,
          scale: a.scale,
          maxSize: a.maxSize || 2048,
          title: redact ? model.title : doc.title,
        });
      }
      const scoped = scopeModel(drawn, a);
      const concise = a.detail === 'concise';
      return {
        path: a.path,
        revision,
        ...(slice.pages.length > 1 ? { page: pageLabel(slice.pages[slice.i]), pages: slice.pages.map(pageLabel) } : {}),
        mode: doc.mode,
        title: doc.title || undefined,
        settings: doc.settings,
        shapes: scoped.nodes.map((n) =>
          concise
            ? {
                id: n.id,
                shape: n.shape,
                label: n.label,
                ...(n.parent ? { in: n.parent } : {}),
                ...(n.tags?.length ? { tags: n.tags } : {}),
                ...(Object.keys(n.data || {}).length ? { data: n.data } : {}),
              }
            : {
                id: n.id,
                shape: n.shape,
                label: n.label,
                in: n.parent || null,
                tags: n.tags,
                data: n.data,
                x: n.x,
                y: n.y,
                w: n.w,
                h: n.h,
                auto: !!n.auto,
                style: n.style,
                locked: !!n.locked,
                body: n.body,
              },
        ),
        connectors: scoped.edges.map((e) =>
          concise
            ? { from: e.from, to: e.to, op: e.op, ...(e.label ? { label: e.label } : {}), ...(e.id ? { id: e.id } : {}) }
            : {
                id: e.id,
                from: e.from,
                fromPort: e.fromPort,
                to: e.to,
                toPort: e.toPort,
                op: e.op,
                label: e.label,
                style: e.style,
                data: e.data,
                ...(e.via?.length ? { via: e.via } : {}),
                ...(e.labelAt != null ? { labelAt: e.labelAt } : {}),
              },
        ),
        ...(concise
          ? {}
          : {
              rules: model.rules,
              notes: model.notes,
              legend: boardLegend(model),
              ...(rankByVotes(scoped).length ? { ranking: rankByVotes(scoped) } : {}),
              ...(model.drawings.length ? { drawings: model.drawings } : {}),
              ...(model.directives?.length ? { sequence: structureOf(model) } : {}),
            }),
        unreadable: doc.errors,
        warnings: doc.warnings,
      };
    }
    case 'apply_board_ops':
      return boardWrite(notes, a, wrote, 'Changed', () => a.ops, { create: true, title: a.title, dryRun: !!a.dry_run });
    case 'create_flow': {
      need(a.path, /\.board\.md$/i, '.board.md notes');
      let old = null;
      try {
        old = await notes.read(a.path);
      } catch {
        old = null;
      }
      refuseDiagram(a.path, old);
      const exists = old != null;
      if (exists && !a.replace) throw new Error(`${a.path} exists; pass replace: true to overwrite it, or use apply_board_ops to add to it.`);
      // a board from a newer Folio is never replaced by an older format
      if (exists && parseBoardDoc(old).readOnly)
        throw new Error(
          `${a.path} was written by a newer version of Folio (format version ${parseBoardDoc(old).settings.version}); it is read-only here and is not replaced.`,
        );
      const { ops, dir } = flowOps(a);
      const fm = `---\nboard: { version: 1, direction: ${dir} }\n---\n\n# ${
        oneLine(a.title) ||
        a.path
          .split('/')
          .pop()
          .replace(/\.board\.md$/i, '')
      }\n\n\`\`\`board\n\`\`\`\n`;
      const doc = parseBoardDoc(fm);
      const res = applyOps(boardModel(doc), ops);
      res.model.layout = { engine: LAYOUT_ENGINE.engine, version: LAYOUT_ENGINE.version, dir };
      const out = writeBoardDoc(doc, res.model);
      const afterDoc = parseBoardDoc(out),
        issues = boardIssues(afterDoc, boardModel(afterDoc));
      const message = await wrote(await notes.write(a.path, out, exists ? undefined : { overwrite: false }), exists ? 'Replaced' : 'Created');
      return {
        message,
        revision: remember(out),
        created: res.created,
        issues,
        next: issues.length ? 'get_board_issues lists the issues' : 'render_board shows the result',
      };
    }
    case 'import_diagram': {
      need(a.path, /\.board\.md$/i, '.board.md notes');
      let src = a.source,
        report = [];
      // detection is strict (paste must not turn prose into shapes); a tool call brings a diagram, so plain
      // key: label lines that Mermaid cannot read are D2
      const fmt =
        a.format || detectDiagram(src) || (/<svg[\s>]/.test(src) ? 'svg' : parseMermaid(src).nodes.length || !parseD2(src).nodes.length ? 'mermaid' : 'd2');
      if (fmt === 'svg') {
        const s = sourceFromSvg(src);
        if (!s) throw new Error('This SVG has no Folio board inside (only SVGs exported from a Folio board do).');
        src = s;
      }
      const reader = {
        outline: parseOutline,
        csv: parseCsv,
        sql: parseSql,
        d2: parseD2,
        dot: parseDot,
        canvas: parseCanvas,
        drawio: readDrawio,
        bpmn: parseBpmn,
        tfstate: parseTfstate,
        excalidraw: parseExcalidraw,
      }[fmt];
      let existing = null;
      try {
        existing = await notes.read(a.path);
      } catch {
        /* new note */
      }
      refuseDiagram(a.path, existing);
      const exists = existing != null;
      const mode = a.mode || (exists ? 'merge' : 'new');
      if (mode === 'new') {
        if (exists) throw new Error(`${a.path} exists; use mode "merge" or "replace", or another path.`);
        let text;
        if (fmt === 'svg') text = src;
        else if (reader) {
          const r = boardFromImport(await reader(src), {
            title: a.path
              .split('/')
              .pop()
              .replace(/\.board\.md$/i, ''),
          });
          text = r.text;
          report = r.report;
        } else {
          const r = boardFromMermaid(src, {
            title: a.path
              .split('/')
              .pop()
              .replace(/\.board\.md$/i, ''),
          });
          text = r.text;
          report = r.report;
        }
        const message = await wrote(await notes.write(a.path, text, { overwrite: false }), 'Imported');
        return { message, revision: remember(text), report, mode };
      }
      const parsed = fmt === 'svg' ? importFromBoard(boardModel(parseBoardDoc(src))) : reader ? await reader(src) : parseMermaid(src);
      report = parsed.report;
      const r = await boardWrite(notes, a, wrote, 'Imported into', (model) => mergeOpsFromMermaid(model, parsed, { replace: mode === 'replace' }));
      return { ...r, report, mode };
    }
    case 'add_shape':
      return single(boardWrite)(notes, a, wrote, 'Added a shape to', () => [
        {
          op: 'add',
          id: a.id,
          kind: a.shape,
          label: a.label,
          in: a.in,
          tags: a.tags,
          data: a.data,
          x: a.x,
          y: a.y,
          w: a.w,
          h: a.h,
          style: a.style,
          body: a.body,
        },
      ]);
    case 'update_shape':
      return single(boardWrite)(notes, a, wrote, 'Updated a shape in', (m) => {
        const n = m.nodes.find((x) => x.id === a.id);
        const op = { op: 'update', id: a.id };
        for (const k of ['new_id', 'label', 'tags', 'data', 'style', 'body', 'locked', 'x', 'y', 'w', 'h']) if (a[k] !== undefined) op[k] = a[k];
        if (a.shape) op.kind = a.shape;
        if (a.in !== undefined) op.in = a.in;
        // a shape placed by auto layout that gets only x or only y keeps its drawn value for the other one
        if (n && n.auto && (a.x == null) !== (a.y == null)) {
          const d = { ...m, nodes: m.nodes.map((q) => ({ ...q })) };
          autoLayout(d);
          const q = d.nodes.find((x) => x.id === a.id);
          op.x ??= q.x;
          op.y ??= q.y;
        }
        return [op];
      });
    case 'remove_shape':
      return single(boardWrite)(notes, a, wrote, 'Removed a shape from', () => [{ op: 'remove', id: a.id }]);
    case 'connect':
      return single(boardWrite)(notes, a, wrote, 'Connected shapes in', () => [
        { op: 'connect', from: a.from, to: a.to, arrow: a.op || '->', label: a.label, id: a.id, fromPort: a.fromPort, toPort: a.toPort, style: a.style },
      ]);
    case 'update_connector':
      return single(boardWrite)(notes, a, wrote, 'Updated a connector in', () => [
        {
          op: 'update_connector',
          id: a.id,
          from: a.from,
          to: a.to,
          index: a.index,
          label: a.label,
          arrow: a.op,
          fromPort: a.fromPort,
          toPort: a.toPort,
          style: a.style,
          data: a.data,
          reverse: a.reverse,
          new_id: a.new_id,
          new_from: a.new_from,
          new_to: a.new_to,
          via: a.via,
          labelAt: a.labelAt,
        },
      ]);
    case 'disconnect':
      return single(boardWrite)(notes, a, wrote, 'Removed a connector from', () => [{ op: 'disconnect', id: a.id, from: a.from, to: a.to }]);
    case 'auto_layout_board':
      return single(boardWrite)(notes, a, wrote, 'Laid out', () => [{ op: 'layout', dir: a.dir || 'LR', scope: a.all ? 'all' : 'auto' }]);
    case 'align_shapes':
      return single(boardWrite)(notes, a, wrote, 'Aligned', () => [{ op: 'align', ids: a.ids, to: a.to }]);
    case 'distribute_shapes':
      return single(boardWrite)(notes, a, wrote, 'Distributed', () => [
        { op: 'distribute', ids: a.ids, axis: a.axis || 'horizontal', ...(a.gap != null ? { gap: a.gap } : {}) },
      ]);
    case 'tidy_board':
      return single(boardWrite)(notes, a, wrote, 'Tidied', () => [{ op: 'tidy', ...(a.ids ? { ids: a.ids } : {}) }]);
    case 'layout_board': {
      if (a.pin?.length === 0 || a.unpin?.length === 0) throw new Error('pin and unpin need at least one id; leave them out for a plain layout');
      if (a.container === '') throw new Error('container is the id of a container; leave it out to lay out the whole board');
      const pins = a.pin?.length || a.unpin?.length,
        wantsLayout = !pins || a.engine || a.scope || a.container || a.dir || a.dirs;
      return single(boardWrite)(
        notes,
        a,
        wrote,
        'Laid out',
        () => [
          ...(a.unpin?.length ? [{ op: 'unpin', ids: a.unpin }] : []),
          ...(a.pin?.length ? [{ op: 'pin', ids: a.pin }] : []),
          ...(wantsLayout
            ? [
                {
                  op: 'layout',
                  dir: a.dir || 'LR',
                  engine: a.engine || 'dagre',
                  scope: a.container ? 'container' : a.scope || 'all',
                  ...(a.container ? { container: a.container } : {}),
                  ...(a.dirs ? { dirs: a.dirs } : {}),
                },
              ]
            : []),
        ],
        { dryRun: !!a.preview },
      );
    }
    case 'check_board_consistency': {
      await readBoard(notes, a.path);
      // the notes of the folder, as many as the listing gives: a folder past its cap is checked in part, and says so
      const listed = notes.notePaths ? await notes.notePaths() : { paths: await notes.allFiles(), capped: false };
      const { issues } = await boardConsistency(notes.root(), a.path, listed.paths, (p) => notes.read(p), undefined, { capped: !!listed.capped });
      return {
        count: issues.length,
        issues,
        ...(listed.capped
          ? { capped: true, note: `The folder has more notes than Folio lists (${listed.paths.length}); links in the rest were not checked.` }
          : {}),
        ...(issues.length ? {} : { message: 'The board matches the folder: every link lands, every src path is there and older than the board.' }),
      };
    }
    case 'get_frames': {
      const text = await readBoard(notes, a.path),
        model = boardModel(parseBoardDoc(text));
      const drawn = { ...model, nodes: model.nodes.map((n) => ({ ...n })) };
      autoLayout(drawn);
      return {
        revision: remember(text),
        frames: drawn.nodes
          .filter((n) => n.shape === 'frame')
          .map((f) => ({ id: f.id, label: f.label, box: [f.x, f.y, f.w, f.h], ids: drawn.nodes.filter((n) => n.parent === f.id).map((n) => n.id) })),
      };
    }
    case 'set_frames':
      return single(boardWrite)(notes, a, wrote, 'Framed', (model) => {
        const seen = new Map(),
          have = new Map(model.nodes.map((n) => [n.id, n])),
          ops = [];
        const named = new Set(),
          finals = new Map(); // finals: the box each frame or container ends with
        for (const f of a.frames) {
          if (named.has(f.id)) throw new Error(`frame ${f.id} is listed twice; give it one entry with all its ids`);
          named.add(f.id);
        }
        for (const f of a.frames)
          for (const id of f.ids) {
            if (seen.has(id) && seen.get(id) !== f.id) throw new Error(`${id} is named in frames ${seen.get(id)} and ${f.id}`);
            seen.set(id, f.id);
            // a frame in a frame grows with its own shapes: nest frames in a call of their own, so every box is computed from the final one
            if (named.has(id)) throw new Error(`frame ${id} is put into frame ${f.id} in the same call; nest frames in a separate set_frames call`);
          }
        for (const f of a.frames) {
          const h = have.get(f.id);
          // a new frame is drawn around the placed shapes it gets (40 px for its title, 20 around), an old one grows to hold them
          const placed = f.ids.map((id) => have.get(id)).filter((n) => n && !n.auto && n.x != null && n.y != null);
          const box = placed.length
            ? [
                Math.min(...placed.map((n) => n.x)) - 20,
                Math.min(...placed.map((n) => n.y)) - 40,
                Math.max(...placed.map((n) => n.x + n.w)) + 20,
                Math.max(...placed.map((n) => n.y + n.h)) + 20,
              ]
            : null;
          if (h && h.shape !== 'frame') throw new Error(`${f.id} is a ${h.shape}, not a frame`);
          // the box the frame ends with: around its shapes when new or unplaced, grown to hold them when placed
          const old = h && !h.auto && h.x != null ? [h.x, h.y, h.x + h.w, h.y + h.h] : null;
          const fin = box && old ? [Math.min(old[0], box[0]), Math.min(old[1], box[1]), Math.max(old[2], box[2]), Math.max(old[3], box[3])] : box;
          if (fin && (fin[2] - fin[0] > LIMITS.maxW || fin[3] - fin[1] > LIMITS.maxW))
            throw new Error(
              `frame ${f.id} would be ${fin[2] - fin[0]}×${fin[3] - fin[1]} px, more than ${LIMITS.maxW}; its shapes are too far apart for one frame`,
            );
          const grows = fin && (!old || fin.some((v, i) => v !== old[i]));
          if (grows && h?.locked) throw new Error(`frame ${f.id} is locked and cannot grow to hold its shapes`);
          if (!h)
            ops.push({
              op: 'add',
              id: f.id,
              kind: 'frame',
              label: f.label ?? f.id,
              ...(fin ? { x: fin[0], y: fin[1], w: fin[2] - fin[0], h: fin[3] - fin[1] } : {}),
            });
          else if (grows) ops.push({ op: 'move', id: f.id, x: fin[0], y: fin[1] }, { op: 'resize', id: f.id, w: fin[2] - fin[0], h: fin[3] - fin[1] });
          if (h && f.label != null && f.label !== h.label) ops.push({ op: 'update', id: f.id, label: f.label });
          for (const id of f.ids) if (have.get(id)?.parent !== f.id) ops.push({ op: 'set_parent', id, parent: f.id });
          if (grows) finals.set(f.id, fin);
        }
        // a frame that grew may now stick out of the container it is in: each placed container up the chain grows to hold it
        for (const [id, fin] of [...finals]) {
          let child = fin,
            p = have.get(id)?.parent;
          for (let k = 0; p && k < 64; k++) {
            const ph = have.get(p);
            if (!ph || !CONTAINERS.includes(ph.shape)) break;
            const cur = finals.get(p) || (!ph.auto && ph.x != null ? [ph.x, ph.y, ph.x + ph.w, ph.y + ph.h] : null);
            // an unplaced container is laid out around what it holds (with its own padding); the ones above it still grow
            if (!cur) {
              child = [child[0] - 20, child[1] - 40, child[2] + 20, child[3] + 20];
              p = ph.parent;
              continue;
            }
            const u = [Math.min(cur[0], child[0] - 20), Math.min(cur[1], child[1] - 40), Math.max(cur[2], child[2] + 20), Math.max(cur[3], child[3] + 20)];
            if (u.every((v, i) => v === cur[i])) break;
            if (ph.locked) throw new Error(`${p} is locked and cannot grow to hold frame ${id}`);
            if (u[2] - u[0] > LIMITS.maxW || u[3] - u[1] > LIMITS.maxW) throw new Error(`${p} would grow past ${LIMITS.maxW} px to hold frame ${id}`);
            finals.set(p, u);
            ops.push({ op: 'move', id: p, x: u[0], y: u[1] }, { op: 'resize', id: p, w: u[2] - u[0], h: u[3] - u[1] });
            child = u;
            p = ph.parent;
          }
        }
        return ops;
      });
    case 'set_cells': {
      need(a.path, /\.sheet\.md$/i, '.sheet.md notes');
      const { text: src, back } = lf(await notes.read(a.path));
      const blocks = parseWorkbook(src);
      const sheets = blocks.filter((b) => b.type === 'sheet');
      const sh = a.sheet ? sheets.find((b) => b.name.toLowerCase() === a.sheet.toLowerCase()) : sheets[0];
      if (!sh) throw new Error(`No sheet named ${a.sheet}. Sheets: ${sheets.map((b) => b.name).join(', ')}.`);
      for (const [ref, v] of Object.entries(a.cells)) {
        const rc = parseAddr(ref);
        if (!rc) throw new Error(`"${ref}" is not a cell address like B7.`);
        const [r, c] = rc;
        if (r < 0 || c < 0 || r >= MAX_ROWS || c >= MAX_COLS)
          throw new Error(`"${ref}" is not a usable cell address (like B7; rows 1 to ${MAX_ROWS}, columns A to ${addr(0, MAX_COLS - 1).replace(/\d+/, '')}).`);
        while (sh.rows.length <= r) sh.rows.push([]);
        const row = sh.rows[r];
        while (row.length <= c) row.push('');
        row[c] = cellText(v);
      }
      const width = Math.max(...sh.rows.map((r) => r.length));
      for (const r of sh.rows) while (r.length < width) r.push('');
      return wrote(
        await notes.write(a.path, back(serializeWorkbook(blocks))),
        `Set ${Object.keys(a.cells).length} cell${Object.keys(a.cells).length === 1 ? '' : 's'} (${addr(0, 0)}…) in`,
      );
    }
    case 'add_sheet': {
      need(a.path, /\.sheet\.md$/i, '.sheet.md notes');
      if (/[\r\n]/.test(a.name)) throw new Error('A sheet name is one line.');
      a.name = a.name.trim();
      if (!a.name) throw new Error('A sheet needs a name.');
      if (a.rows && (a.rows.length > MAX_ROWS || a.rows.some((r) => r.length > MAX_COLS)))
        throw new Error(`A sheet is limited to ${MAX_ROWS} rows and ${MAX_COLS} columns.`);
      let existing = null;
      try {
        existing = await notes.read(a.path);
      } catch {
        /* new note */
      }
      const { text: src, back } = lf(existing ?? '');
      const blocks = existing == null ? [] : parseWorkbook(src);
      const sheets = blocks.filter((b) => b.type === 'sheet' && !b.fresh);
      if (sheets.some((b) => b.name.toLowerCase() === a.name.toLowerCase())) throw new Error(`A sheet named ${a.name} already exists.`);
      const rows = (
        a.rows?.length
          ? a.rows
          : [
              ['A', 'B', 'C'],
              ['', '', ''],
            ]
      ).map((r) => r.map(cellText));
      const kept = blocks.filter((b) => !b.fresh);
      kept.push({ type: 'sheet', name: a.name, named: true, headingLines: [], rows, align: [], meta: {} });
      return wrote(await notes.write(a.path, back(serializeWorkbook(kept))), 'Added a sheet to');
    }
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
