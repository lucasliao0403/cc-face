# **cc-face**: turn claude code into an anime girl

an ascii anime girl who lives in your terminal and reacts to claude code.

![Demo](https://raw.githubusercontent.com/lucasliao0403/cc-face/main/demo.gif)

## Install

```bash
npm i -g cc-face
```

requires node.js >= 18 and [claude code](https://docs.anthropic.com/en/docs/claude-code) installed.

## usage

**Terminal 1** — launch claude code with the face server:
```bash
cc-face
```

**Terminal 2** — open the face renderer:
```bash
cc-face -face
```

## how it works

cc-face runs as two processes connected via a local socket:

1. **wrapper** (`cc-face`) — spawns claude code in a virtual terminal ([node-pty](https://github.com/microsoft/node-PTY)) and broadcasts state updates over socket
2. **renderer** (`cc-face -f`) — renders ASCII frames with smooth per-character transitions

frames are stored as JPEG, converted into ASCII at launch, and dynamically scaled to fit the terminal.

### Options

| Flag | Description |
|---|---|
| `--face <path>` | Load a custom face definition |
| `-face, -f` | Run only the face renderer |
| `--debug` | Print diagnostics before launching |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

The face automatically detects Claude's state:

| Expression | Trigger |
|---|---|
| **Idle** | claude is not active |
| **Listening** | You're typing a prompt |
| **Thinking** | claude is reasoning |
| **Typing** | claude is generating output |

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
