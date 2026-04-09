// ── Tunable constants ───────────────────────────────────────────────
//
// All timing, rendering, and state-detection knobs in one place.

export const config = {
  // ── Rendering ───────────────────────────────────────────────────
  /** Minimum ms between normal animation frames (~12 fps). */
  minRenderIntervalMs: 83,

  // ── Transitions ─────────────────────────────────────────────────
  /** Total duration of the per-character flip transition (ms). */
  transitionDurationMs: 80,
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

  // ── Genie effect transition ──────────────────────────────────────
  /** Total duration of the genie minimize/restore animation (ms). */
  genieDurationMs: 75,
  /** Render interval during genie transition (~60 fps). */
  genieTickMs: 16,
  /** How much bottom rows lead the animation (0–1). */
  genieRowLeadFactor: 0.4,
  /** Progress threshold (0–1) at which density fade begins. */
  genieFadeThreshold: 0.7,

  // ── Face visibility hysteresis ─────────────────────────────────
  /** Sustained idle duration before face appears (ms). */
  faceShowDelayMs: 2000,
  /** Cooldown after hiding before face can show again (ms). */
  faceCooldownMs: 1500,

  // ── IPC ─────────────────────────────────────────────────────────
  /** Delay before retrying a failed IPC connection (ms). */
  ipcRetryMs: 1000,
};
