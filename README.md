# claude-face

Animated ASCII face for Claude Code — reacts to AI state in real-time.

## Install

```bash
npm i -g claude-face
```

## Usage

Two terminals: Claude runs in one, the face renders in the other. They talk over a Unix socket.

**Terminal 1** — launch Claude with the face server:
```bash
claude-face
```

**Terminal 2** — open the face renderer:
```bash
claude-face --face-only
```

### Options

| Flag | Description |
|---|---|
| `--face <path>` | Load a custom face definition |
| `--face-only` | Run only the face renderer |
| `--theme dark\|light\|auto` | Color theme (default: `auto`) |
| `--no-face` | Plain passthrough, no face server |
| `--debug` | Print diagnostics before launching |

## Custom faces

Export a `FaceDefinition` from a TypeScript file:

```ts
import { FaceDefinition } from 'claude-face/src/types';

const myFace: FaceDefinition = {
  name: 'robot',
  width: 16,
  height: 5,
  expressions: {
    idle: { name: 'idle', frames: [{ art: [/* ... */] }] },
    typing: { /* ... */ },
    thinking: { /* ... */ },
  },
};

export default myFace;
```

```bash
claude-face --face ./my-face.ts
```

## Local development

```bash
npm install
npm run build
npm test
npx tsx bin/cli.ts              # run wrapper
npx tsx bin/cli.ts --face-only  # run face renderer
```

## License

MIT
