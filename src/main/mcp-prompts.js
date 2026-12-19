// Folio MCP — prompts for boards: ready-made requests an assistant client can offer (slash commands in most clients).
// Each one returns instructions that use the board tools, so the work is reviewable like any other board write.
// Same shape as PROMPTS in mcp-tools.js (which holds Diagram this repo and Check a board visually) and appended to it; `needs` is the tool a prompt cannot work without.
import { z } from 'zod';

const path = z.string().describe('Path of a .board.md note');

export const BOARD_PROMPTS = [
  {
    name: 'diagram_this_note',
    title: 'Diagram this note',
    needs: 'apply_board_ops',
    description: 'Turn a note (a PRD, a design doc, meeting notes) into a board.',
    args: { note: z.string().describe('Path of the note to read'), path: path.describe('Board to write') },
    text: (a) =>
      `Read ${a.note} with read_note and turn what it describes into a board at ${a.path}. Pick the diagram that fits (flow for a process, C4 for a system, sequence for an exchange). Call get_board_reference first. If the board exists, call get_board and add to it with apply_board_ops; never pass replace: true unless the user asks. For a new plain flow use create_flow, otherwise apply_board_ops; keep labels short, then get_board_issues and render_board. Add add_note (kind question) on anything the note leaves unclear instead of inventing it.`,
  },
  {
    name: 'review_architecture',
    title: 'Review architecture',
    needs: 'add_note',
    description: 'Review an architecture board against the C4 checklist and its forbid rules.',
    args: { path },
    text: (a) =>
      `Review the architecture board ${a.path}. Call get_board_rules (style and forbid rules) and get_board_issues, then get_board. Check the C4 basics: a title and a legend, every element has a kind and a technology, every connector has a label that matches its direction, nothing floats unconnected. Report broken rules first, then risks (single points of failure, shapes with many dependents, missing external systems). For each finding add_note (kind question or task) anchored on the shapes it is about; change nothing else without being asked.`,
  },
  {
    name: 'missing_edge_cases',
    title: 'Missing edge cases',
    needs: 'add_note',
    description: 'Find what a flow does not handle.',
    args: { path },
    text: (a) =>
      `Read the flow ${a.path} with get_board. List the edge cases it does not handle: decisions with an unhandled exit, no failure or timeout path, missing retries, steps without an owner. Add each as add_note (kind question) on the shape concerned, so the user can accept or reject them one by one.`,
  },
  {
    name: 'cluster_stickies',
    title: 'Cluster stickies',
    needs: 'set_frames',
    description: 'Group sticky notes by theme into frames in one reviewable change.',
    args: { path },
    text: (a) =>
      `Call get_board on ${a.path}. Group the shapes by theme (read their labels), name each theme, and call set_frames once with every frame and its ids, so the whole grouping is one change in the review. Do not rename or delete any shape.`,
  },
  {
    name: 'summarise_board',
    title: 'Summarise board',
    needs: 'describe_board',
    description: 'Explain a board in plain words.',
    args: { path },
    text: (a) =>
      `Call describe_board on ${a.path} (and get_board with detail full if you need the notes and status). Summarise what the board shows in a short paragraph, then list open notes, blocked items and decisions. Change nothing.`,
  },
  {
    name: 'expand_node',
    title: 'Expand node',
    needs: 'apply_board_ops',
    description: 'Break one shape into its parts.',
    args: { path, id: z.string().describe('Id of the shape to expand') },
    text: (a) =>
      `In ${a.path}, expand the shape ${a.id}: call get_board with around "${a.id}", then add the parts it is made of inside it (set it as their container, making it a group if needed) and connect them with labelled connectors, using apply_board_ops in one batch. Keep every existing id and connector.`,
  },
  {
    name: 'translate_labels',
    title: 'Translate labels',
    needs: 'apply_board_ops',
    description: 'Translate the labels of a board.',
    args: { path, language: z.string().max(60).describe('Target language') },
    text: (a) =>
      `Translate the labels of ${a.path} into ${a.language}. Call get_board (concise), then one apply_board_ops batch of update ops (shapes) and update_connector ops (connectors: by id, or from and to with index when several connectors share the ends, so each gets its own translation) that change only "label" (ids and kinds stay). Leave names of products, code and ids as they are.`,
  },
];
