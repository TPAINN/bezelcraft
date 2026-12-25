#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createServer } from './server.ts';

// stdout belongs to the protocol. Everything for people goes to stderr.
const HELP = `bezelcraft-mcp: local MCP server for device mockups

Usage: bezelcraft-mcp [--root <project folder>]

Tools can only read and write inside the project folder. Without --root it is
$BEZELCRAFT_ROOT, or the folder the client starts the server in.
`;

const version = (JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
try {
  const { values } = parseArgs({ options: { root: { type: 'string' }, help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' } } });
  if (values.help) process.stderr.write(HELP);
  else if (values.version) process.stderr.write(`${version}\n`);
  else await createServer({ root: path.resolve(values.root ?? process.env.BEZELCRAFT_ROOT ?? process.cwd()), version }).connect(new StdioServerTransport());
} catch (error) {
  process.stderr.write(`bezelcraft-mcp: ${(error as Error).message}\n`);
  process.exitCode = 2;
}
