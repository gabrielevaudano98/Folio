// Folio MCP — prompts for boards: ready-made requests an assistant client can offer (slash commands in most clients).
// Each one returns instructions that use the board tools, so the work is reviewable like any other board write.
import { z } from 'zod';

const path = z.string().describe('Path of a .board.md note');
const text = (t) => ({ messages: [{ role: 'user', content: { type: 'text', text: t } }] });

export const BOARD_PROMPTS = [
  { name: 'diagram_this_repository', title: 'Diagram this repository',
    description: 'Build or update a C4 board of the repository: systems, containers and their connections, merged by id so a second run updates the board instead of duplicating it.',
    args: { path: path.optional().describe('Board to build or update; Architecture.board.md when left out'), focus: z.string().max(300).optional().describe('What to focus on (a service, a layer)') },
    run: (a) => text(`Diagram this repository as a C4 board in ${a.path || 'Architecture.board.md'}.
1. Read the repository first: its README, the top-level folders, build and deploy files (Dockerfile, compose, CI), package or module manifests and the entry points. Do not guess what you have not read.${a.focus ? `\n   Focus on: ${a.focus}.` : ''}
2. Call get_board_reference once. If the board exists, call get_board (detail concise) so you reuse its ids.
3. Model it at C4 container level: people as kind actor with tag person; each deployable (service, app, database, queue) as a shape with data {technology: ..., src: <its folder>}; external systems with tag external; group them in a group or package named for the system. Every connector gets a label saying what flows and, where it helps, the protocol.
4. Use stable ids taken from folder or service names (orders-api, orders-db). Write with apply_board_ops (or import_diagram mode "merge" from Mermaid/D2): the same ids update shapes in place and never duplicate them, and shapes you leave out are kept. Do not move shapes the user placed.
5. Run get_board_issues and fix what it reports, then render_board to check the picture. Finish with a short list of what you added, changed and could not determine.`) },
  { name: 'diagram_this_note', title: 'Diagram this note',
    description: 'Turn a note (a PRD, a design doc, meeting notes) into a board.',
    args: { note: z.string().describe('Path of the note to read'), path: path.describe('Board to write') },
    run: (a) => text(`Read ${a.note} with read_note and turn what it describes into a board at ${a.path}. Pick the diagram that fits (flow for a process, C4 for a system, sequence for an exchange). Call get_board_reference first. If the board exists, call get_board and add to it with apply_board_ops; never pass replace: true unless the user asks. For a new plain flow use create_flow, otherwise apply_board_ops; keep labels short, then get_board_issues and render_board. Add add_note (kind question) on anything the note leaves unclear instead of inventing it.`) },
  { name: 'review_architecture', title: 'Review architecture',
    description: 'Review an architecture board against the C4 checklist and the rules in its front matter.',
    args: { path },
    run: (a) => text(`Review the architecture board ${a.path}. Call get_board_rules (house and architecture rules) and get_board_issues, then get_board. Check the C4 basics: a title and a legend, every element has a kind and a technology, every connector has a label that matches its direction, nothing floats unconnected. Report broken rules first, then risks (single points of failure, shapes with many dependents, missing external systems). For each finding add_note (kind question or task) anchored on the shapes it is about; change nothing else without being asked.`) },
  { name: 'missing_edge_cases', title: 'Missing edge cases',
    description: 'Find what a flow does not handle.',
    args: { path },
    run: (a) => text(`Read the flow ${a.path} with get_board. List the edge cases it does not handle: decisions with an unhandled exit, no failure or timeout path, missing retries, steps without an owner. Add each as add_note (kind question) on the shape concerned, so the user can accept or reject them one by one.`) },
  { name: 'cluster_stickies', title: 'Cluster stickies',
    description: 'Group sticky notes by theme into frames in one reviewable change.',
    args: { path },
    run: (a) => text(`Call get_board on ${a.path}. Group the shapes by theme (read their labels), name each theme, and call set_frames once with every frame and its ids, so the whole grouping is one change in the review. Do not rename or delete any shape.`) },
  { name: 'summarise_board', title: 'Summarise board',
    description: 'Explain a board in plain words.',
    args: { path },
    run: (a) => text(`Call describe_board on ${a.path} (and get_board with detail full if you need the notes and status). Summarise what the board shows in a short paragraph, then list open notes, blocked items and decisions. Change nothing.`) },
  { name: 'expand_node', title: 'Expand node',
    description: 'Break one shape into its parts.',
    args: { path, id: z.string().describe('Id of the shape to expand') },
    run: (a) => text(`In ${a.path}, expand the shape ${a.id}: call get_board with around "${a.id}", then add the parts it is made of inside it (set it as their container, making it a group if needed) and connect them with labelled connectors, using apply_board_ops in one batch. Keep every existing id and connector.`) },
  { name: 'translate_labels', title: 'Translate labels',
    description: 'Translate the labels of a board.',
    args: { path, language: z.string().max(60).describe('Target language') },
    run: (a) => text(`Translate the labels of ${a.path} into ${a.language}. Call get_board (concise), then one apply_board_ops batch of update ops (shapes) and update_connector ops (connectors, by id or from and to) that change only "label" (ids and kinds stay). Leave names of products, code and ids as they are.`) },
];

export function registerBoardPrompts(server) {
  for (const p of BOARD_PROMPTS) server.registerPrompt(p.name, { title: p.title, description: p.description, argsSchema: p.args }, (a) => p.run(a || {}));
}
