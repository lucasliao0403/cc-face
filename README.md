# cc-face: Animated ASCII anime girl for Claude Code

An expressive ASCII face that reacts to Claude Code in real-time. It monitors Claude's activity and changes expression based on what Claude is doing — idle, listening, thinking, or typing.

## Install

```bash
npm i -g cc-face
```

Requires Node.js >= 18 and [Claude Code](https://docs.anthropic.com/en/docs/claude-code) installed.

## Usage

Run Claude Code in one terminal, and render the face in another.

**Terminal 1** — launch Claude with the face server:
```bash
cc-face
```

**Terminal 2** — open the face renderer:
```bash
cc-face -face
```

The face automatically detects Claude's state:

| Expression | Trigger |
|---|---|
| **Idle** | Claude is not active (relaxed blinking animation) |
| **Listening** | You're typing a prompt |
| **Thinking** | Claude is reasoning (spinner/thinking indicator detected) |
| **Typing** | Claude is generating output |

### Options

| Flag | Description |
|---|---|
| `--face <path>` | Load a custom face definition |
| `-face, -f` | Run only the face renderer |
| `--theme dark\|light\|auto` | Color theme (default: `auto`) |
| `--no-face` | Plain passthrough, no face server |
| `--debug` | Print diagnostics before launching |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

### Environment variables

| Variable | Description |
|---|---|
| `CLAUDE_PATH` | Override the path to the Claude binary |

## How it works

cc-face runs as two processes connected via a Unix domain socket:

1. **Wrapper** (`cc-face`) — spawns Claude Code in a PTY, monitors the output stream for state changes (spinner characters, text output, etc.), and broadcasts state updates over IPC.
2. **Renderer** (`cc-face -face`) — connects to the wrapper, receives state updates, and renders the appropriate animated ASCII frames with smooth per-character transitions.

Each expression has 26-27 hand-drawn ASCII frames that loop with configurable timing. Transitions between expressions use a sigmoid-distributed per-character flip effect.

## Custom faces

Export a `FaceDefinition` from a TypeScript file:

```ts
import { FaceDefinition } from 'cc-face/src/types';

const myFace: FaceDefinition = {
  name: 'robot',
  width: 16,
  height: 5,
  expressions: {
    idle: { name: 'idle', frames: [{ art: [/* ... */] }] },
    typing: { /* ... */ },
    thinking: { /* ... */ },
    listening: { /* ... */ },
  },
};

export default myFace;
```

```bash
cc-face --face ./my-face.ts
```

## Local development

```bash
npm install
npm run build
npm run dev                    # run wrapper (tsx bin/cli.ts)
npm run dev -- -face           # run face renderer
npm test                       # run tests once
npm run test:watch             # run tests in watch mode
```

## License

MIT
