# **cc-face**: turn claude code into an anime girl

an ascii anime girl who lives in your terminal and reacts to claude code.

![Demo](https://raw.githubusercontent.com/lucasliao0403/cc-face/main/demo.gif)

## Install

```bash
npm i -g cc-face
```

requires node.js >= 18 and [claude code](https://docs.anthropic.com/en/docs/claude-code) installed.

## usage

```bash
cc-face
```

that's it. one terminal, one command. cc-face wraps claude code and shows an animated ascii face that reacts to what claude is doing.

when claude is idle for a couple seconds, the face appears fullscreen with a genie expand animation. when you start typing or claude starts working, the face genie-shrinks away and claude's normal interface takes over.

## how it works

cc-face spawns claude code in a virtual terminal ([node-pty](https://github.com/microsoft/node-pty)), intercepts its output to detect state, and renders the face on an alternate screen buffer during idle periods.

frames are stored as JPEG, converted into ASCII at launch, and dynamically scaled to fit the terminal.

the face uses a **genie effect** (macOS dock-style minimize/restore animation) to transition smoothly between fullscreen and hidden. a hysteresis system prevents flickering during rapid state changes.

### Options

| Flag | Description |
|---|---|
| `--theme dark\|light\|auto` | Color theme (default: auto) |
| `-h, --help` | Show help |
| `-v, --version` | Show version |

### Expressions

| Expression | Trigger |
|---|---|
| **Idle** | claude is not active |
| **Listening** | you're typing a prompt |
| **Thinking** | claude is reasoning |
| **Typing** | claude is generating output |

## Local development

```bash
npm install
npm run build
npm run dev                    # run cc-face (tsx bin/cli.ts)
npm test                       # run tests once
npm run test:watch             # run tests in watch mode
```

## License

MIT
