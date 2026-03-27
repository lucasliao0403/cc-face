#!/usr/bin/env node
import { run } from '../src/main.js';
import { CliOptions } from '../src/types.js';
import { createRequire } from 'node:module';

// ── Argument parsing ────────────────────────────────────────────────

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    theme: 'auto',
    noFace: false,
    displayOnly: false,
    debug: false,
    help: false,
    version: false,
  };

  const args = argv.slice(2); // skip node and script path

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];

    if (arg === '--help' || arg === '-h') {
      options.help = true;
      continue;
    }

    if (arg === '--version' || arg === '-v') {
      options.version = true;
      continue;
    }

    if (arg === '--no-face') {
      options.noFace = true;
      continue;
    }

    if (arg === '-display' || arg === '-f') {
      options.displayOnly = true;
      continue;
    }

    if (arg === '--debug') {
      options.debug = true;
      continue;
    }

    if (arg === '--sock') {
      i++;
      if (i >= args.length) {
        console.error('Error: --sock requires a socket path argument.');
        process.exit(1);
      }
      options.socketPath = args[i];
      continue;
    }

    if (arg.startsWith('--sock=')) {
      options.socketPath = arg.slice('--sock='.length);
      continue;
    }

    if (arg === '--face') {
      i++;
      if (i >= args.length) {
        console.error('Error: --face requires a path argument.');
        process.exit(1);
      }
      options.facePath = args[i];
      continue;
    }

    if (arg.startsWith('--face=')) {
      options.facePath = arg.slice('--face='.length);
      continue;
    }

    if (arg === '--theme') {
      i++;
      if (i >= args.length) {
        console.error('Error: --theme requires a value (dark, light, or auto).');
        process.exit(1);
      }
      const value = args[i];
      if (value !== 'dark' && value !== 'light' && value !== 'auto') {
        console.error(`Error: invalid theme "${value}". Must be dark, light, or auto.`);
        process.exit(1);
      }
      options.theme = value;
      continue;
    }

    if (arg.startsWith('--theme=')) {
      const value = arg.slice('--theme='.length);
      if (value !== 'dark' && value !== 'light' && value !== 'auto') {
        console.error(`Error: invalid theme "${value}". Must be dark, light, or auto.`);
        process.exit(1);
      }
      options.theme = value;
      continue;
    }

    console.error(`Error: unknown option "${arg}".`);
    process.exit(1);
  }

  return options;
}

// ── Help text ───────────────────────────────────────────────────────

const HELP_TEXT = `\
cc-face — Animated ASCII face for Claude Code

Usage: cc-face [options]

Options:
  --face <path>          Load a custom face definition
  -display, -f           Run only the face renderer (connect to running wrapper)
  --sock <path>          Socket path to connect to (used with -display)
  --theme dark|light|auto  Color theme (default: auto)
  --no-face              Run Claude without the face overlay
  --debug                Print diagnostic info before launching
  -h, --help             Show this help
  -v, --version          Show version`;

// ── Main ────────────────────────────────────────────────────────────

const options = parseArgs(process.argv);

if (options.help) {
  console.log(HELP_TEXT);
  process.exit(0);
}

if (options.version) {
  const require = createRequire(import.meta.url);
  const pkg = require('../package.json') as { version: string };
  console.log(pkg.version);
  process.exit(0);
}

async function main() {
  if (options.debug) {
    const { findClaude, resolveSymlink } = await import('../src/pty.js');
    try {
      const claudePath = findClaude();
      const target = resolveSymlink(claudePath);
      console.error(`[debug] claude path: ${claudePath}${target ? ` -> ${target} (symlink)` : ''}`);
    } catch (err) {
      console.error(`[debug] claude path: NOT FOUND (${err instanceof Error ? err.message : err})`);
    }
    const cols = process.stdout.columns ?? '?';
    const rows = process.stdout.rows ?? '?';
    console.error(`[debug] terminal: ${cols}x${rows}`);
    console.error(`[debug] node: ${process.version}, platform: ${process.platform} ${process.arch}`);
    console.error(`[debug] cwd: ${process.cwd()}`);
  }

  await run(options);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`cc-face: ${message}`);
  process.exit(1);
});
