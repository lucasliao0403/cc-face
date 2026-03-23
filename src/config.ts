// ── Tunable constants ───────────────────────────────────────────────
//
// All timing, rendering, and state-detection knobs in one place.

export const config = {
  // ── Rendering ───────────────────────────────────────────────────
  /** Minimum ms between normal animation frames (~6 fps). */
  minRenderIntervalMs: 166,

  // ── Transitions ─────────────────────────────────────────────────
  /** Total duration of the per-character flip transition (ms). */
  transitionDurationMs: 200,
  /** Render interval during a transition (~30 fps). */
  transitionTickMs: 33,
  /** Logistic steepness — higher = sharper sigmoid S-curve. */
  sigmoidSteepness: 7,

  // ── State detection ─────────────────────────────────────────────
  /** No PTY activity for this long → idle. */
  idleTimeoutMs: 500,
  /** Debounce window before committing a state change. */
  debounceMs: 100,
  /** How often accumulated PTY data is processed (ms). */
  feedSampleIntervalMs: 50,
  /** Minimum printable chars in a PTY chunk to trigger 'typing'. */
  minPrintableLen: 3,
  /** After a thinking pattern, suppress typing transitions for this long. */
  thinkingCooldownMs: 400,
  /** Inactivity timeout before leaving 'listening' state. */
  listeningTimeoutMs: 1000,

  // ── IPC ─────────────────────────────────────────────────────────
  /** Delay before retrying a failed IPC connection (ms). */
  ipcRetryMs: 1000,
};
