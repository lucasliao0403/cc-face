# cc-face Crash Investigation

## Symptom
Application crashes after approximately 1 minute of use.

## Root Cause: Unbounded stdout writes without backpressure

`FaceRenderer.render()` (`src/face.ts:221`) calls `process.stdout.write(out)` without
checking the return value or waiting for `'drain'` events. When `write()` returns `false`,
the internal buffer is full and the caller should pause — this code never does.

During active Claude usage, two things compound:

1. **Idle animation at ~5fps** — 26 frames over 5000ms (~192ms/frame), each doing a full
   `\x1b[2J` screen clear + cursor repositioning + multi-row colored output.
2. **Rapid state transitions during streaming** — `StateMachine.feed()` runs on every PTY
   data chunk. State bounces between `typing`/`thinking` rapidly; each transition triggers
   `setState()` → `render()` → another full screen clear + redraw.

This produces 10–50+ full redraws/second during active streaming. Each writes a multi-KB
ANSI string. Without backpressure, Node.js buffers everything internally. Over ~1 minute
the write buffer grows until OOM.

## Contributing Factors

### 1. Full screen clear on every frame (`face.ts:204`)
`\x1b[2J` clears the entire screen before every render. Should overwrite in-place with
cursor positioning, avoiding flicker and reducing I/O volume.

### 2. Per-call allocations in `renderRow` (`face.ts:21-23`)
Every row on every frame runs `spans.filter().sort()`, creating new arrays. For the
26-frame idle animation, that's ~1300 throwaway arrays per cycle — steady GC pressure.

### 3. No render throttling or frame skipping
The `setTimeout` chain in `playSequence` fires unconditionally. If the system falls behind,
frames queue up rather than being dropped.

### 4. Synchronous recursion in `startCycle` with gap=0 (`face.ts:133,143`)
When `reverse: false` and `gap: 0`, `startCycle` calls itself synchronously from the
`onDone` callback. Default expressions don't hit this path, but it's a latent tight-loop
bug for any future multi-frame expression with those config values.

### 5. No dirty-checking in renderer
`render()` always does a full redraw even when the frame hasn't changed. Repeated
`setState()` calls for the same visual state waste CPU and stdout bandwidth.

### 6. String concatenation in render loop (`face.ts:200-219`)
Building the output string via `+=` in a loop creates many intermediate strings for GC.

## Minor Issues

- `faces/idle/tmp_frames/` contains 2.7MB of unused JPEG reference images (loader only
  reads `.txt` files).
- ANSI stripping (`state.ts:57`) runs regex replace on every PTY data chunk, creating
  string garbage during high-throughput streaming.
