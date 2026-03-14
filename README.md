# claude-face

Animated ASCII face for Claude Code — reacts to AI state in real-time.

<!-- TODO: demo.gif -->

## Install

```bash
npm i -g claude-face
```

## Usage

claude-face uses a two-terminal architecture: Claude runs untouched in your terminal, and the face renders in a separate terminal window. They communicate via a Unix domain socket.

**Terminal 1** — launch Claude with the face server:

```bash
claude-face
```

**Terminal 2** — open the face renderer:

```bash
claude-face --face-only
```

The face window works anywhere: macOS Terminal, iTerm2, VS Code split terminal, tmux pane, etc.

```bash
claude-face --no-face             # plain passthrough, no IPC server
claude-face --face ./my-face.ts   # load a custom face definition
claude-face --face-only --theme dark  # face window with forced dark theme
```

### Options

| Flag | Description |
|---|---|
| `--face <path>` | Load a custom face definition file |
| `--face-only` | Run only the face renderer (connect to running wrapper) |
| `--theme dark\|light\|auto` | Color theme (default: `auto`) |
| `--no-face` | Run Claude without the face overlay |
| `--debug` | Print diagnostic info before launching |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

## How it works

### Architecture

```
Terminal 1 (user's)              Terminal 2 (any terminal)
┌─────────────────────┐          ┌──────────────────┐
│ claude-face          │  IPC     │ claude-face       │
│  └─ spawns claude   │──socket──│  --face-only      │
│  └─ state machine   │  state   │  └─ face renderer │
│  └─ transparent I/O │  events  │  └─ animations    │
│                     │          │                    │
│ (Claude runs here   │          │  .-""""-.          │
│  completely normal)  │          │ |  O  O  |        │
└─────────────────────┘          └──────────────────┘
```

### PTY wrapper

claude-face spawns `claude` as a child process in a pseudo-terminal (PTY) via `node-pty`. All input/output passes through untouched — Claude Code runs exactly as normal at full terminal size.

### IPC via Unix socket

The wrapper process runs a Unix domain socket server at `$TMPDIR/claude-face.sock`. When the state machine detects a state change, it broadcasts newline-delimited JSON (`{"state":"thinking","ts":1234567890}\n`) to all connected face clients. The face-only client auto-reconnects if the connection drops.

### State detection

A stream parser strips ANSI codes from PTY output and matches patterns to determine Claude's current state:

| State | Trigger | Next state |
|---|---|---|
| **idle** | No output for 500ms | — |
| **talking** | Non-control text flowing | → idle (on silence) |
| **thinking** | Braille spinners (`⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏`), thinking phases (`·✢✳✶✻✽`), keywords | → idle (on silence) |
| **error** | `Error:`, `ERR!`, `FATAL` patterns | → idle (on silence) |
| **happy** | `Done`, `Complete`, `Success` | → idle (after 2s) |
| **sleeping** | No output for 30s | → idle (on output) |
| **blink** | Random 2–6s timer (from idle only) | → idle (after 150ms) |

State detection patterns are borrowed from [tweakcc](https://github.com/tweak-cc/tweakcc).

### Declarative frame system

Face data is fully decoupled from rendering logic. A `FaceDefinition` contains named `Expression`s, each with one or more `Frame`s. Each frame is plain ASCII art plus optional `ColorSpan[]` annotations that map character regions to color roles.

```ts
interface FaceDefinition {
  name: string;
  width: number;
  height: number;
  expressions: Record<string, Expression>;
}

interface Expression {
  name: string;
  frames: Frame[];
  frameDuration?: number; // ms between frames
}

interface Frame {
  art: string[];        // ASCII rows
  colors?: ColorSpan[]; // color annotations
}
```

### Animation

A timer cycles through an expression's frames at `frameDuration` intervals. Blink triggers randomly (2–6s) only from the idle state, with a 150ms hold. In face-only mode, blink runs locally (no round-trip over IPC).

## Custom faces

Create a TypeScript file exporting a `FaceDefinition`:

```ts
import { FaceDefinition } from 'claude-face/src/types';

const myFace: FaceDefinition = {
  name: 'robot',
  width: 16,
  height: 5,
  expressions: {
    idle: {
      name: 'idle',
      frames: [{
        art: [
          '  +----------+  ',
          '  | [O]  [O] |  ',
          '  |    ==    |  ',
          '  |  \\____/  |  ',
          '  +----------+  ',
        ],
      }],
    },
    // ... other required expressions:
    // blink, talking, thinking, error, happy, sleeping
  },
};

export default myFace;
```

Then run:

```bash
claude-face --face ./my-face.ts
claude-face --face-only  # in another terminal
```

## Development

```bash
npm install
npm run build    # compile TypeScript
npm test         # run all tests
npx tsx bin/cli.ts          # dev: run wrapper
npx tsx bin/cli.ts --face-only  # dev: run face renderer
```

## License

MIT
