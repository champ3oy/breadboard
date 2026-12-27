/** The docs, in reading order. */
export const DOCS_PAGES = [
  { slug: '', path: '/docs', name: 'Get started', intro: 'Wire a circuit, write its code and watch it run, before you buy a single part.' },
  { slug: 'connect', path: '/docs/connect', name: 'Connect your agent', intro: 'One address, whichever agent you use. It asks you to sign in the first time.' },
  { slug: 'build', path: '/docs/build', name: 'What you can build', intro: 'Circuits, code and boards, and what to ask your agent for.' },
  { slug: 'together', path: '/docs/together', name: 'Work together', intro: 'You and your agent, in the same project at the same time.' },
  { slug: 'people', path: '/docs/people', name: 'Share a project', intro: 'Invite people to edit with you, or only to look.' },
  { slug: 'mcp', path: '/docs/mcp', name: 'MCP reference', intro: 'Every tool your agent gets, and what it takes.' },
  { slug: 'data', path: '/docs/data', name: 'Your data', intro: 'Where your work is kept, and how to keep it safe.' },
] as const;
export type DocsSlug = (typeof DOCS_PAGES)[number]['slug'];

/** The tools by what they're for. A test checks that none is missing. */
export const TOOL_GROUPS = [
  { name: 'Projects', tools: ['list_projects', 'create_project', 'get_project', 'rename_project'] },
  { name: 'Files', tools: ['create_file', 'move_file', 'delete_file'] },
  { name: 'Parts', tools: ['find_parts', 'describe_part'] },
  { name: 'Circuits', tools: ['read_circuit', 'edit_circuit', 'list_wired_pins'] },
  { name: 'Code', tools: ['read_code', 'write_code', 'edit_code', 'compile_code'] },
  { name: 'Running it', tools: ['run_circuit'] },
  { name: 'PCBs', tools: ['read_pcb', 'edit_pcb'] },
  { name: '3D models', tools: ['read_model', 'edit_model'] },
  { name: 'Cases', tools: ['read_case', 'edit_case'] },
];

/** What the menu lists under the page you're on: the titles of its parts, in order. */
export const SECTIONS: Record<DocsSlug, readonly string[]> = {
  '': ['What breadboard is', 'Make your first circuit', 'Let your agent build one'],
  connect: ['The address', 'Claude Code', 'Codex', 'Cursor', 'VS Code with Copilot', 'Gemini CLI', 'Windsurf', 'Apps on the web', 'If it doesn’t work'],
  build: ['Circuits', 'Code', 'Running it', 'PCBs', 'Before you build it for real', 'Asking well'],
  together: ['At the same time', 'What it can’t do', 'Taking access away'],
  people: ['Invite someone', 'What each person can do', 'Editing at once', 'Taking someone off', 'From another computer'],
  mcp: ['Connection', ...TOOL_GROUPS.map((g) => g.name)],
  data: ['Where it is', 'Back up', 'Take a project with you', 'Forgotten password', 'Set up email'],
};
