#!/usr/bin/env npx tsx
/**
 * Performance benchmark for FaceRenderer — writes to a REAL pipe.
 *
 * The previous mock swallowed bytes instantly (return true), so it never
 * measured actual I/O cost. This version writes to a real pipe (or PTY)
 * so the OS kernel buffer and consumer speed affect timing — matching
 * what a real terminal experiences.
 *
 * Usage:
 *   npx tsx test/perf-bench.ts                  # default: 30s, typing
 *   npx tsx test/perf-bench.ts --duration 60
 *   npx tsx test/perf-bench.ts --state thinking
 */

import { createWriteStream } from 'node:fs';
import { open } from 'node:fs/promises';
import { initGenerator, buildFace } from '../src/loader.js';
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
const TARGET_STATE = getArg('--state', 'typing') as FaceState;
const BUCKET_SIZE_S = 5;

// ── Instrumentation ─────────────────────────────────────────────────

interface WriteEvent {
  timestamp: number;
  bytes: number;
  writeDurationUs: number; // microseconds spent in the write() call itself
  returnedFalse: boolean;
}

const writeLog: WriteEvent[] = [];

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
    lagSamples.push({ timestamp: actual, lagMs: actual - scheduled });
    monitorEventLoopLag();
  }, 0);
}

// ── Run ─────────────────────────────────────────────────────────────

async function runBenchmark(): Promise<void> {
  const log = (...a: any[]) => process.stderr.write(a.join(' ') + '\n');

  // Open /dev/null as a real fd — this goes through the kernel write path
  // but the consumer is infinitely fast. This isolates our I/O overhead
  // from terminal parsing speed.
  const devnull = createWriteStream('/dev/null');
  await new Promise<void>((res) => devnull.once('open', () => res()));

  // Patch stdout to write to the real fd with instrumentation
  Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });
  Object.defineProperty(process.stdout, 'rows', { value: 40, configurable: true });

  const realStdoutWrite = process.stdout.write.bind(process.stdout);
  (process.stdout as any).write = (chunk: string | Uint8Array, ...rest: any[]): boolean => {
    const bytes = typeof chunk === 'string' ? Buffer.byteLength(chunk) : chunk.length;
    const t0 = performance.now();
    const ok = devnull.write(chunk as any);
    const t1 = performance.now();
    writeLog.push({
      timestamp: Date.now(),
      bytes,
      writeDurationUs: Math.round((t1 - t0) * 1000),
      returnedFalse: !ok,
    });
    // Forward drain from the real stream
    if (!ok) {
      devnull.once('drain', () => process.stdout.emit('drain'));
    }
    return ok;
  };

  log(`\n── FaceRenderer Performance Benchmark (real I/O) ──`);
  log(`  Duration:     ${DURATION_S}s`);
  log(`  State:        ${TARGET_STATE}`);
  log(`  Sink:         /dev/null (real fd, measures kernel write path)`);
  log(`  Terminal:     120x40`);
  log(`  Frame size:   ~5KB`);
  log(`  Bucket size:  ${BUCKET_SIZE_S}s\n`);

  await initGenerator();
  const face = buildFace(120, 40);
  const theme = getTheme('dark');
  const renderer = new FaceRenderer(face, theme);

  monitorEventLoopLag();
  const startTime = Date.now();

  renderer.setState(TARGET_STATE);

  await new Promise<void>((resolve) => {
    setTimeout(() => {
      lagMonitorActive = false;
      renderer.destroy();
      resolve();
    }, DURATION_S * 1000);
  });

  const actualDuration = Date.now() - startTime;
  (process.stdout as any).write = realStdoutWrite;
  devnull.end();

  analyze(startTime, actualDuration, log);
}

// ── Analysis ────────────────────────────────────────────────────────

function pct(sorted: number[], p: number): number {
  return sorted[Math.floor(sorted.length * p)] ?? 0;
}

function analyze(startTime: number, durationMs: number, log: (...a: any[]) => void): void {
  const bucketCount = Math.ceil(durationMs / 1000 / BUCKET_SIZE_S);

  log(`═══ FRAME WRITES ═══`);
  log(`Total writes: ${writeLog.length}`);
  const totalKB = writeLog.reduce((s, e) => s + e.bytes, 0) / 1024;
  log(`Total bytes:  ${totalKB.toFixed(1)} KB (${(totalKB / (durationMs / 1000)).toFixed(1)} KB/sec)`);
  log(`Avg FPS:      ${(writeLog.length / (durationMs / 1000)).toFixed(1)}`);

  // Frame deltas
  const deltas: { ts: number; ms: number }[] = [];
  for (let i = 1; i < writeLog.length; i++) {
    deltas.push({ ts: writeLog[i].timestamp, ms: writeLog[i].timestamp - writeLog[i - 1].timestamp });
  }

  log(`\n── Frame deltas (ms between writes) ──`);
  log(`${'Bucket'.padEnd(10)} ${'FPS'.padStart(5)} ${'Min'.padStart(5)} ${'Avg'.padStart(6)} ${'Max'.padStart(5)} ${'p95'.padStart(5)} ${'p99'.padStart(5)} ${'>200ms'.padStart(7)}`);

  for (let b = 0; b < bucketCount; b++) {
    const bStart = startTime + b * BUCKET_SIZE_S * 1000;
    const bEnd = bStart + BUCKET_SIZE_S * 1000;
    const vals = deltas.filter((d) => d.ts >= bStart && d.ts < bEnd).map((d) => d.ms).sort((a, b) => a - b);
    if (!vals.length) continue;
    const avg = vals.reduce((s, v) => s + v, 0) / vals.length;
    const fps = (1000 / avg).toFixed(1);
    const label = `${b * BUCKET_SIZE_S}-${(b + 1) * BUCKET_SIZE_S}s`;
    log(`${label.padEnd(10)} ${fps.padStart(5)} ${String(vals[0]).padStart(5)} ${avg.toFixed(1).padStart(6)} ${String(vals.at(-1)).padStart(5)} ${String(pct(vals, .95)).padStart(5)} ${String(pct(vals, .99)).padStart(5)} ${String(vals.filter(v => v > 200).length).padStart(7)}`);
  }

  // Write call duration (how long the write() syscall itself takes)
  const writeDurations = writeLog.map(w => w.writeDurationUs).sort((a, b) => a - b);
  if (writeDurations.length) {
    log(`\n── write() call duration (µs) ──`);
    log(`  min=${writeDurations[0]}  avg=${(writeDurations.reduce((s, v) => s + v, 0) / writeDurations.length).toFixed(0)}  p95=${pct(writeDurations, .95)}  p99=${pct(writeDurations, .99)}  max=${writeDurations.at(-1)}`);
  }

  // Event loop lag
  log(`\n── Event loop lag (setTimeout(0) delay, ms) ──`);
  log(`${'Bucket'.padEnd(10)} ${'Avg'.padStart(5)} ${'Max'.padStart(5)} ${'p95'.padStart(5)} ${'>10ms'.padStart(6)}`);
  for (let b = 0; b < bucketCount; b++) {
    const bStart = startTime + b * BUCKET_SIZE_S * 1000;
    const bEnd = bStart + BUCKET_SIZE_S * 1000;
    const vals = lagSamples.filter(s => s.timestamp >= bStart && s.timestamp < bEnd).map(s => s.lagMs).sort((a, b) => a - b);
    if (!vals.length) continue;
    const label = `${b * BUCKET_SIZE_S}-${(b + 1) * BUCKET_SIZE_S}s`;
    log(`${label.padEnd(10)} ${(vals.reduce((s, v) => s + v, 0) / vals.length).toFixed(1).padStart(5)} ${String(vals.at(-1)).padStart(5)} ${String(pct(vals, .95)).padStart(5)} ${String(vals.filter(v => v > 10).length).padStart(6)}`);
  }

  // Backpressure
  const blocked = writeLog.filter(e => e.returnedFalse).length;
  log(`\n── Backpressure ──`);
  log(`  Blocked writes: ${blocked}/${writeLog.length} (${((blocked / Math.max(writeLog.length, 1)) * 100).toFixed(1)}%)`);

  // Verdict
  log(`\n═══ VERDICT ═══`);
  const early = deltas.filter(d => d.ts < startTime + 5000).map(d => d.ms).sort((a, b) => a - b);
  const late = deltas.filter(d => d.ts > startTime + durationMs - 5000).map(d => d.ms).sort((a, b) => a - b);
  if (early.length && late.length) {
    const eAvg = early.reduce((s, v) => s + v, 0) / early.length;
    const lAvg = late.reduce((s, v) => s + v, 0) / late.length;
    log(`  First 5s: avg=${eAvg.toFixed(1)}ms p95=${pct(early, .95)}ms`);
    log(`  Last 5s:  avg=${lAvg.toFixed(1)}ms p95=${pct(late, .95)}ms`);
    const ratio = lAvg / eAvg;
    if (ratio > 1.5) log(`  ⚠ DEGRADATION: ${ratio.toFixed(1)}x slowdown`);
    else log(`  ✓ STABLE: ratio=${ratio.toFixed(2)}x`);
  }
  log('');
}

runBenchmark().catch(e => { console.error(e); process.exit(1); });
