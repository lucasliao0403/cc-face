#!/usr/bin/env node
import { run } from '../src/main.js';
import { CliOptions } from '../src/types.js';
import { createRequire } from 'node:module';

// ── Argument parsing ────────────────────────────────────────────────

function parseArgs(argv: string[]): CliOptions {
  const options: CliOptions = {
    theme: 'auto',
    help: false,
    version: false,
  };

  const args = argv.slice(2);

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
  --theme dark|light|auto  Color theme (default: auto)
  -h, --help               Show this help
  -v, --version            Show version`;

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

run(options).catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`cc-face: ${message}`);
  process.exit(1);
});
