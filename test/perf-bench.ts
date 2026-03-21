#!/usr/bin/env npx tsx
/**
 * Performance benchmark for FaceRenderer.
 *
 * Runs the renderer against a mock stdout for a fixed duration, collecting:
 *   1. Frame deltas  — ms between consecutive renderNow() writes
 *   2. Event-loop lag — setTimeout(0) actual latency (shows if loop is starved)
 *   3. Backpressure  — how often write() returns false, drain→write gap
 *   4. Total bytes   — how much data the renderer produces over time
 *
 * Results are bucketed into time windows so you can see early vs. late behavior.
 * A freeze shows up as: frame deltas spiking, event loop lag climbing, or both
 * getting worse in later buckets compared to earlier ones.
 *
 * Usage:
 *   npx tsx test/perf-bench.ts                  # defaults: 30s, typing, fast terminal
 *   npx tsx test/perf-bench.ts --duration 60    # run for 60s
 *   npx tsx test/perf-bench.ts --slow-drain 50  # simulate terminal that takes 50ms to drain
 *   npx tsx test/perf-bench.ts --state thinking # test a different animation state
 */

import { loadDefaultFace } from '../src/loader.js';
import { getTheme } from '../src/theme.js';
import { FaceRenderer } from '../src/face.js';
import type { FaceState } from '../src/types.js';

// ── Args ────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
function getArg(name: string, fallback: string): string {
  const idx = args.indexOf(name);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : fallback;
}

const DURATION_S = parseInt(getArg('--duration', '30'), 10);
const SLOW_DRAIN_MS = parseInt(getArg('--slow-drain', '0'), 10);
const TARGET_STATE = getArg('--state', 'typing') as FaceState;
const BUCKET_SIZE_S = 5;

// ── Mock stdout ─────────────────────────────────────────────────────
//
// The FaceRenderer does: this.stdoutDraining = process.stdout.write(out)
// and listens for process.stdout 'drain' events.
//
// We monkey-patch process.stdout.write to intercept all writes.
// In slow-drain mode, write() returns false and we emit 'drain' after a delay,
// exactly simulating a real TTY that can't keep up.

interface WriteEvent {
  timestamp: number;
  bytes: number;
  returnedFalse: boolean;
}

const writeLog: WriteEvent[] = [];
let mockDrainPending = false;

const realStdoutWrite = process.stdout.write.bind(process.stdout);

function mockWrite(chunk: string | Uint8Array, ...rest: any[]): boolean {
  const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;

  if (SLOW_DRAIN_MS > 0) {
    // Simulate slow terminal: return false, emit drain after delay
    const shouldBlock = !mockDrainPending;
    writeLog.push({ timestamp: Date.now(), bytes, returnedFalse: shouldBlock });

    if (shouldBlock) {
      mockDrainPending = true;
      setTimeout(() => {
        mockDrainPending = false;
        process.stdout.emit('drain');
      }, SLOW_DRAIN_MS);
      return false;
    }
    // If a drain is already pending, drop the write (renderer should be skipping via stdoutDraining)
    return true;
  }

  // Fast terminal: always returns true (no backpressure)
  writeLog.push({ timestamp: Date.now(), bytes, returnedFalse: false });
  return true;
}

// ── Event-loop lag monitor ──────────────────────────────────────────

interface LagSample {
  timestamp: number;
  lagMs: number;
}

const lagSamples: LagSample[] = [];
let lagMonitorActive = true;

function monitorEventLoopLag(): void {
  if (!lagMonitorActive) return;

  const scheduled = Date.now();
  setTimeout(() => {
    const actual = Date.now();
    lagSamples.push({
      timestamp: actual,
      lagMs: actual - scheduled, // ideal would be ~1ms for setTimeout(0)
    });
    monitorEventLoopLag();
  }, 0);
}

// ── Run benchmark ───────────────────────────────────────────────────

async function runBenchmark(): Promise<void> {
  // Patch stdout BEFORE creating renderer (it hooks 'drain' in constructor)
  (process.stdout as any).write = mockWrite;
  Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });
  Object.defineProperty(process.stdout, 'rows', { value: 40, configurable: true });

  // Use stderr for our output since stdout is mocked
  const log = (...args: any[]) => process.stderr.write(args.join(' ') + '\n');

  log(`\n── FaceRenderer Performance Benchmark ──`);
  log(`  Duration:     ${DURATION_S}s`);
  log(`  State:        ${TARGET_STATE}`);
  log(`  Slow drain:   ${SLOW_DRAIN_MS > 0 ? SLOW_DRAIN_MS + 'ms' : 'off (fast terminal)'}`);
  log(`  Terminal:     120x40`);
  log(`  Bucket size:  ${BUCKET_SIZE_S}s\n`);

  const face = loadDefaultFace();
  const theme = getTheme('dark');
  const renderer = new FaceRenderer(face, theme);

  // Start event loop monitoring
  monitorEventLoopLag();
  const startTime = Date.now();

  // Start animation
  renderer.setState(TARGET_STATE);

  // Wait for duration
  await new Promise<void>((resolve) => {
    setTimeout(() => {
      lagMonitorActive = false;
      renderer.destroy();
      resolve();
    }, DURATION_S * 1000);
  });

  const actualDuration = Date.now() - startTime;

  // Restore stdout
  (process.stdout as any).write = realStdoutWrite;

  // Analyze
  analyze(startTime, actualDuration, log);
}

// ── Analysis ────────────────────────────────────────────────────────

function percentile(sorted: number[], p: number): number {
  return sorted[Math.floor(sorted.length * p)] ?? 0;
}

function analyze(startTime: number, durationMs: number, log: (...args: any[]) => void): void {
  const bucketCount = Math.ceil(durationMs / 1000 / BUCKET_SIZE_S);

  // ── Frame writes ────────────────────────────────────────────────
  log(`═══ FRAME WRITES ═══`);
  log(`Total writes: ${writeLog.length}`);
  log(`Total bytes:  ${(writeLog.reduce((s, e) => s + e.bytes, 0) / 1024).toFixed(1)} KB`);
  log(`Avg FPS:      ${(writeLog.length / (durationMs / 1000)).toFixed(1)}`);

  // Compute deltas between consecutive writes
  const deltas: { timestamp: number; deltaMs: number }[] = [];
  for (let i = 1; i < writeLog.length; i++) {
    deltas.push({
      timestamp: writeLog[i].timestamp,
      deltaMs: writeLog[i].timestamp - writeLog[i - 1].timestamp,
    });
  }

  log(`\n── Frame delta by time bucket ──`);
  log(`${'Bucket'.padEnd(12)} ${'Writes'.padStart(7)} ${'Min'.padStart(6)} ${'Avg'.padStart(6)} ${'Max'.padStart(6)} ${'p95'.padStart(6)} ${'p99'.padStart(6)} ${'Stalls>100'.padStart(11)}`);

  for (let b = 0; b < bucketCount; b++) {
    const bucketStart = startTime + b * BUCKET_SIZE_S * 1000;
    const bucketEnd = bucketStart + BUCKET_SIZE_S * 1000;
    const vals = deltas
      .filter((d) => d.timestamp >= bucketStart && d.timestamp < bucketEnd)
      .map((d) => d.deltaMs)
      .sort((a, b) => a - b);

    if (vals.length === 0) continue;

    const label = `${b * BUCKET_SIZE_S}-${(b + 1) * BUCKET_SIZE_S}s`;
    const writes = writeLog.filter((w) => w.timestamp >= bucketStart && w.timestamp < bucketEnd).length;
    log(
      `${label.padEnd(12)} ${String(writes).padStart(7)} ${vals[0].toFixed(0).padStart(6)} ${(vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1).padStart(6)} ${vals[vals.length - 1].toFixed(0).padStart(6)} ${percentile(vals, 0.95).toFixed(0).padStart(6)} ${percentile(vals, 0.99).toFixed(0).padStart(6)} ${String(vals.filter((d) => d > 100).length).padStart(11)}`,
    );
  }

  // ── Event loop lag ──────────────────────────────────────────────
  log(`\n═══ EVENT LOOP LAG (setTimeout(0) actual delay) ═══`);
  log(`Total samples: ${lagSamples.length}`);
  log(`\n── Lag by time bucket ──`);
  log(`${'Bucket'.padEnd(12)} ${'Count'.padStart(6)} ${'Min'.padStart(6)} ${'Avg'.padStart(6)} ${'Max'.padStart(6)} ${'p95'.padStart(6)} ${'Spikes>10'.padStart(10)}`);

  for (let b = 0; b < bucketCount; b++) {
    const bucketStart = startTime + b * BUCKET_SIZE_S * 1000;
    const bucketEnd = bucketStart + BUCKET_SIZE_S * 1000;
    const vals = lagSamples
      .filter((s) => s.timestamp >= bucketStart && s.timestamp < bucketEnd)
      .map((s) => s.lagMs)
      .sort((a, b) => a - b);

    if (vals.length === 0) continue;

    const label = `${b * BUCKET_SIZE_S}-${(b + 1) * BUCKET_SIZE_S}s`;
    log(
      `${label.padEnd(12)} ${String(vals.length).padStart(6)} ${vals[0].toFixed(0).padStart(6)} ${(vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1).padStart(6)} ${vals[vals.length - 1].toFixed(0).padStart(6)} ${percentile(vals, 0.95).toFixed(0).padStart(6)} ${String(vals.filter((s) => s > 10).length).padStart(10)}`,
    );
  }

  // ── Backpressure ────────────────────────────────────────────────
  const blocked = writeLog.filter((e) => e.returnedFalse);
  log(`\n═══ BACKPRESSURE ═══`);
  log(`Writes blocked (returned false): ${blocked.length} / ${writeLog.length} (${((blocked.length / Math.max(writeLog.length, 1)) * 100).toFixed(1)}%)`);

  // ── Verdict ─────────────────────────────────────────────────────
  log(`\n═══ VERDICT ═══`);
  const earlyDeltas = deltas.filter((d) => d.timestamp < startTime + 5000).map((d) => d.deltaMs).sort((a, b) => a - b);
  const lateDeltas = deltas.filter((d) => d.timestamp > startTime + durationMs - 5000).map((d) => d.deltaMs).sort((a, b) => a - b);

  if (earlyDeltas.length > 0 && lateDeltas.length > 0) {
    const earlyAvg = earlyDeltas.reduce((s, v) => s + v, 0) / earlyDeltas.length;
    const lateAvg = lateDeltas.reduce((s, v) => s + v, 0) / lateDeltas.length;

    log(`  First 5s:  avg=${earlyAvg.toFixed(1)}ms  p95=${percentile(earlyDeltas, 0.95).toFixed(0)}ms  p99=${percentile(earlyDeltas, 0.99).toFixed(0)}ms`);
    log(`  Last 5s:   avg=${lateAvg.toFixed(1)}ms  p95=${percentile(lateDeltas, 0.95).toFixed(0)}ms  p99=${percentile(lateDeltas, 0.99).toFixed(0)}ms`);

    const ratio = lateAvg / earlyAvg;
    if (ratio > 1.5) {
      log(`  ⚠ DEGRADATION: late frames ${ratio.toFixed(1)}x slower than early`);
    } else {
      log(`  ✓ STABLE: late/early ratio = ${ratio.toFixed(2)}x`);
    }
  }

  const earlyLag = lagSamples.filter((s) => s.timestamp < startTime + 5000).map((s) => s.lagMs);
  const lateLag = lagSamples.filter((s) => s.timestamp > startTime + durationMs - 5000).map((s) => s.lagMs);
  if (earlyLag.length > 0 && lateLag.length > 0) {
    const earlyAvgLag = earlyLag.reduce((s, v) => s + v, 0) / earlyLag.length;
    const lateAvgLag = lateLag.reduce((s, v) => s + v, 0) / lateLag.length;
    log(`  Event loop: first 5s avg=${earlyAvgLag.toFixed(1)}ms, last 5s avg=${lateAvgLag.toFixed(1)}ms`);
  }

  log('');
}

runBenchmark().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});
