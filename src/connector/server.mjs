#!/usr/bin/env node
// The connector: lets any AI that speaks MCP (Claude, and many others) use Dayflock.
// It talks to the open app, so changes appear on screen at once. With the app closed it edits the saved file.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import { askApp } from './bridge.mjs';
import { runTool } from './run.mjs';
import { INSIDE, INSTRUCTIONS, TOOLS, checked } from './tools.mjs';
import { openStore } from '../main/store.mjs';
import { iso } from '../shared/dates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DATA = process.env.DAYFLOCK_DATA ?? path.join(ROOT, 'data');
// Set when Dayflock itself started the AI: "planner", or "project:<id>" for one working on a project.
const inside = process.env.DAYFLOCK_INSIDE ?? '';
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

/** With the app closed: open the file, make the change, close it again. */
let before = null;
function onFile(tool, args) {
  if (tool === 'see_screen') throw new Error('Dayflock is not open. Ask the person to start it (npm start in the dayflock folder).');
  const store = openStore(DATA);
  if (tool === 'undo') {
    if (!before) throw new Error('There is nothing to undo.');
    store.set(before);
    before = null;
    store.close();
    return { text: 'Undone.' };
  }
  const old = store.get();
  const { state, data, text } = runTool(tool, args, old, { today: iso(new Date()) });
  if (state !== old) { before = old; store.set(state); store.close(); }
  return { text: text ?? JSON.stringify(data, null, 1), offline: state !== old };
}

async function call(tool, args, client) {
  if (tool === 'widget_guide') return { content: [{ type: 'text', text: fs.readFileSync(path.join(ROOT, 'docs/WIDGETS.md'), 'utf8') }] };
  if (args.saved !== undefined && JSON.stringify(args.saved).length > 50000) throw new Error('saved is over 50 KB.');
  // A question for the person can wait as long as they like.
  const live = await askApp(DATA, { tool, args, client, inside }, tool === 'approve' ? 0 : 30000);
  if (!live && (tool === 'approve' || tool === 'work_on_project')) throw new Error('Dayflock is closed.');
  const { text, image, offline } = live ?? onFile(tool, args);
  return { content: [
    ...(image ? [{ type: 'image', data: image, mimeType: 'image/png' }] : []),
    ...(text ? [{ type: 'text', text: offline ? `${text}\n(Dayflock is closed. This will show when it opens.)` : text }] : []),
  ] };
}

function createServer() {
  const server = new McpServer({ name: 'dayflock', title: 'Dayflock', version }, { instructions: INSTRUCTIONS });
  for (const [tool, [description, , annotations]] of Object.entries({ ...TOOLS, ...INSIDE[inside.split(':')[0]] })) {
    server.registerTool(tool, { description, inputSchema: checked(tool), annotations }, async (args, ctx) => {
      const who = ctx?.mcpReq?.envelope?.['io.modelcontextprotocol/clientInfo'] ?? server.server.getClientVersion?.();
      try {
        return await call(tool, args, who?.title ?? who?.name ?? '');
      } catch (err) {
        return { isError: true, content: [{ type: 'text', text: err.message }] };
      }
    });
  }
  return server;
}

serveStdio(createServer);
