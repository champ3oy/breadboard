import type { ReactNode } from 'react';
import { B, C } from './parts';

export const MCP = `${window.location.origin}/mcp`;
const json = (value: unknown) => JSON.stringify(value, null, 2);
type Step = { say: ReactNode; code?: { title: string; label: string; text: string } };
const terminal = (label: string, text: string) => ({ title: 'Terminal', label, text });

/** How each agent is connected, for the docs and the Connect Agents page alike. `mark` is its logo's name, and `next` is what to do with what was copied. */
export const AGENTS: { name: string; mark: string; copy: string; next: string; steps: Step[] }[] = [
  { name: 'Claude Code', mark: 'Claude', copy: 'command', next: 'Run it in a terminal, then type /mcp in Claude Code to sign in.', steps: [
    { say: 'Run this in a terminal.', code: terminal('the Claude Code command', `claude mcp add --transport http --scope user \\\n  breadboard ${MCP}`) },
    { say: <>Start Claude Code and type <C>/mcp</C>. Choose breadboard and sign in.</> },
  ] },
  { name: 'Codex', mark: 'Codex', copy: 'command', next: 'Run it in a terminal. It opens your browser to sign in.', steps: [
    { say: 'Run these in a terminal. The second one signs you in.', code: terminal('the Codex commands', `codex mcp add breadboard --url ${MCP}\ncodex mcp login breadboard`) },
  ] },
  { name: 'Cursor', mark: 'Cursor', copy: 'settings', next: 'Paste it into ~/.cursor/mcp.json, then sign in from Cursor’s MCP settings.', steps: [
    { say: <>Add this to <C>~/.cursor/mcp.json</C>.</>, code: { title: '~/.cursor/mcp.json', label: 'the Cursor settings', text: json({ mcpServers: { breadboard: { url: MCP } } }) } },
    { say: 'Open the MCP settings in Cursor and sign in to breadboard.' },
  ] },
  { name: 'VS Code with Copilot', mark: 'GitHub Copilot', copy: 'settings', next: 'Paste it into your mcp.json, start the server there and sign in.', steps: [
    { say: <>Run <B>MCP: Open User Configuration</B> from the Command Palette and add this.</>, code: { title: 'mcp.json', label: 'the VS Code settings', text: json({ servers: { breadboard: { type: 'http', url: MCP } } }) } },
    { say: 'Start the server from that file, and sign in when VS Code asks.' },
  ] },
  { name: 'Gemini CLI', mark: 'Gemini', copy: 'command', next: 'Run it in a terminal, then type /mcp auth breadboard in Gemini to sign in.', steps: [
    { say: 'Run this in a terminal.', code: terminal('the Gemini command', `gemini mcp add --transport http --scope user \\\n  breadboard ${MCP}`) },
    { say: <>Start Gemini CLI in a folder you’ve told it to trust, and type <C>/mcp auth breadboard</C>.</> },
  ] },
  { name: 'Windsurf', mark: 'Windsurf', copy: 'settings', next: 'Paste it into ~/.codeium/windsurf/mcp_config.json, then sign in when it asks.', steps: [
    { say: <>Add this to <C>~/.codeium/windsurf/mcp_config.json</C>.</>, code: { title: 'mcp_config.json', label: 'the Windsurf settings', text: json({ mcpServers: { breadboard: { serverUrl: MCP } } }) } },
    { say: 'Refresh the MCP servers in Windsurf, and sign in when it asks.' },
  ] },
];
export const OTHER: (typeof AGENTS)[number] = { name: 'Something else', mark: '', copy: 'address', next: 'Add it to your agent as an HTTP MCP server, then sign in when it asks.', steps: [
  { say: 'Add an MCP server to your agent with this address. If it asks for a type, choose HTTP.', code: { title: 'Server URL', label: 'the MCP address', text: MCP } },
  { say: 'Sign in when it opens your browser.' },
] };
