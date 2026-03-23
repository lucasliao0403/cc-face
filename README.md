# cc-face: Animated ASCII anime girl for Claude Code

## Install

```bash
npm i -g cc-face
```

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

### Options

| Flag | Description |
|---|---|
| `--face <path>` | Load a custom face definition |
| `-face, -f` | Run only the face renderer |
| `--theme dark\|light\|auto` | Color theme (default: `auto`) |
| `--no-face` | Plain passthrough, no face server |
| `--debug` | Print diagnostics before launching |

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
npm test
npx tsx bin/cli.ts              # run wrapper
npx tsx bin/cli.ts -face        # run face renderer
```

## License

MIT
