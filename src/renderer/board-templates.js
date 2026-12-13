// Folio — starter boards, defined once as operations on ids (the same ones apply_board_ops takes). The MCP tool
// create_board writes one; a template picker in the app can list BOARD_TEMPLATES and apply the same ops.
const add = (id, kind, label, extra = {}) => ({ op: 'add', id, kind, label, ...extra });
const link = (from, to, label, arrow) => ({ op: 'connect', from, to, ...(label ? { label } : {}), ...(arrow ? { arrow } : {}) });

export const BOARD_TEMPLATES = {
  flowchart: {
    title: 'Flowchart', description: 'Start, steps, a decision with two exits and an end.', direction: 'TB',
    ops: [add('start', 'terminator', 'Start'), add('step', 'rect', 'Do the work'), add('check', 'diamond', 'Done?'), add('fix', 'rect', 'Fix it'), add('end', 'terminator', 'End'),
      link('start', 'step'), link('step', 'check'), link('check', 'end', 'yes'), link('check', 'fix', 'no'), link('fix', 'step')],
  },
  'c4-context': {
    title: 'C4 context', description: 'One system, its users and the systems around it (C4 level 1).', direction: 'TB',
    ops: [add('customer', 'actor', 'Customer', { tags: ['person'], data: { description: 'Uses the system' } }),
      add('system', 'rounded', 'Our system', { tags: ['system'], data: { description: 'What it does, in one line' } }),
      add('payments', 'rounded', 'Payment provider', { tags: ['system', 'external'], data: { description: 'Takes the payments' } }),
      add('mail', 'rounded', 'Email service', { tags: ['system', 'external'], data: { description: 'Sends the emails' } }),
      link('customer', 'system', 'Uses'), link('system', 'payments', 'Charges cards through'), link('system', 'mail', 'Sends email through')],
  },
  'org-chart': {
    title: 'Org chart', description: 'A head, two leads and their teams.', direction: 'TB',
    ops: [add('ceo', 'rounded', 'Head of company'), add('eng', 'rounded', 'Head of Engineering'), add('ops', 'rounded', 'Head of Operations'),
      add('dev1', 'rect', 'Engineer'), add('dev2', 'rect', 'Engineer'), add('ops1', 'rect', 'Coordinator'),
      link('ceo', 'eng'), link('ceo', 'ops'), link('eng', 'dev1'), link('eng', 'dev2'), link('ops', 'ops1')],
  },
  'mind-map': {
    title: 'Mind map', description: 'A centre idea with three branches.', direction: 'LR',
    ops: [add('centre', 'ellipse', 'Main idea'), add('a', 'rounded', 'Branch A'), add('b', 'rounded', 'Branch B'), add('c', 'rounded', 'Branch C'),
      add('a1', 'rect', 'Point'), add('a2', 'rect', 'Point'), add('b1', 'rect', 'Point'), add('c1', 'rect', 'Point'),
      link('centre', 'a', '', '--'), link('centre', 'b', '', '--'), link('centre', 'c', '', '--'), link('a', 'a1', '', '--'), link('a', 'a2', '', '--'), link('b', 'b1', '', '--'), link('c', 'c1', '', '--')],
  },
  sequence: {
    title: 'Sequence diagram', description: 'A client, an API and a database exchanging messages.', direction: 'LR',
    ops: [add('client', 'lifeline', 'Client'), add('api', 'lifeline', 'API'), add('db', 'lifeline', 'Database'),
      link('client', 'api', 'Request', '->>'), link('api', 'db', 'Query', '->>'), link('db', 'api', 'Rows', '-->>'), link('api', 'client', 'Response', '-->>')],
  },
};
export const boardTemplateNames = () => Object.keys(BOARD_TEMPLATES);
