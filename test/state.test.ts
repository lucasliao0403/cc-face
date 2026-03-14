import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { StateMachine } from '../src/state.js';

describe('StateMachine', () => {
  let sm: StateMachine;
  let onChange: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    onChange = vi.fn();
    sm = new StateMachine(onChange);
  });

  afterEach(() => {
    sm.destroy();
    vi.useRealTimers();
  });

  it('initial state is idle', () => {
    expect(sm.getState()).toBe('idle');
  });

  it('transitions to talking on normal text', () => {
    sm.feed('Hello world');
    expect(sm.getState()).toBe('talking');
  });

  it('transitions to thinking on spinner chars', () => {
    sm.feed('⠋');
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to thinking on thinking phases', () => {
    sm.feed('✢');
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to thinking on keyword', () => {
    sm.feed('Thinking...');
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to error on error patterns', () => {
    sm.feed('Error: something failed');
    expect(sm.getState()).toBe('error');
  });

  it('error takes priority over talking', () => {
    sm.feed('Error: long text here that would also match talking');
    expect(sm.getState()).toBe('error');
  });

  it('transitions to happy on success', () => {
    sm.feed('Done');
    expect(sm.getState()).toBe('happy');
  });

  it('transitions to idle after 500ms of no output', () => {
    sm.feed('Hello world');
    expect(sm.getState()).toBe('talking');

    vi.advanceTimersByTime(600);
    expect(sm.getState()).toBe('idle');
  });

  it('transitions to sleeping after 30s', () => {
    sm.feed('Hello world');
    expect(sm.getState()).toBe('talking');

    vi.advanceTimersByTime(31_000);
    expect(sm.getState()).toBe('sleeping');
  });

  it('blink only triggers from idle state', () => {
    const blinkCallback = vi.fn();
    const blinkSm = new StateMachine(blinkCallback);

    // Machine starts idle, start blink loop
    blinkSm.startBlinkLoop();

    // Advance timers enough for at least one blink cycle (max delay is 6s)
    vi.advanceTimersByTime(7_000);

    // Should have received at least one blink transition while idle
    const blinkEvents = blinkCallback.mock.calls.filter(
      ([event]: [{ next: string }]) => event.next === 'blink',
    );
    expect(blinkEvents.length).toBeGreaterThan(0);

    // Verify that every blink transition came from the 'idle' state
    // (i.e., blink never fires when the machine was in a non-idle state)
    for (const [event] of blinkEvents) {
      expect(event.prev).toBe('idle');
    }

    blinkSm.destroy();
  });

  it('calls onStateChange callback with correct StateEvent', () => {
    sm.feed('Hello world');

    expect(onChange).toHaveBeenCalledTimes(1);
    const event = onChange.mock.calls[0][0];
    expect(event.prev).toBe('idle');
    expect(event.next).toBe('talking');
    expect(typeof event.timestamp).toBe('number');
  });

  it('destroy() cleans up timers', () => {
    sm.feed('Hello world');
    expect(sm.getState()).toBe('talking');

    onChange.mockClear();
    sm.destroy();

    // Advance timers well beyond idle and sleep thresholds
    vi.advanceTimersByTime(60_000);

    // No further callbacks should have been invoked
    expect(onChange).not.toHaveBeenCalled();
  });

  // ── Settled state tests ──────────────────────────────────────────

  describe('settled states', () => {
    it('transitions to warning when output settles with warning text', () => {
      sm.feed('Warning: something is deprecated');
      // During streaming, should be talking (not warning)
      expect(sm.getState()).toBe('talking');

      // After idle timeout, settled patterns are checked
      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('warning');
    });

    it('transitions to testing when output settles with test results', () => {
      sm.feed('PASS src/foo.test.ts');
      expect(sm.getState()).toBe('talking');

      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('testing');
    });

    it('transitions to working when output settles with build text', () => {
      sm.feed('Compiling TypeScript...');
      expect(sm.getState()).toBe('talking');

      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('working');
    });

    it('transitions to waiting when output settles with prompt text', () => {
      sm.feed('Continue? (y/n)');
      expect(sm.getState()).toBe('talking');

      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('waiting');
    });

    it('settled states do not trigger during streaming', () => {
      sm.feed('Warning: something');
      expect(sm.getState()).toBe('talking');

      // Feed more data before idle fires — resets timer
      sm.feed('more output');
      expect(sm.getState()).toBe('talking');
    });

    it('warning reverts to idle after holdMs', () => {
      sm.feed('Warning: deprecated API');
      vi.advanceTimersByTime(600); // idle fires → warning
      expect(sm.getState()).toBe('warning');

      vi.advanceTimersByTime(3_100); // holdMs (3000) expires
      expect(sm.getState()).toBe('idle');
    });

    it('testing reverts to idle after holdMs', () => {
      sm.feed('vitest results');
      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('testing');

      vi.advanceTimersByTime(3_100);
      expect(sm.getState()).toBe('idle');
    });

    it('working reverts to idle after holdMs', () => {
      sm.feed('npm install packages');
      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('working');

      vi.advanceTimersByTime(3_100);
      expect(sm.getState()).toBe('idle');
    });

    it('waiting stays until next output (no holdMs)', () => {
      sm.feed('Proceed? (y/n)');
      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('waiting');

      // Even after a long time, still waiting
      vi.advanceTimersByTime(10_000);
      // Will transition to sleeping via sleep timer, but let's check
      // that it didn't revert to idle from a holdMs timer
      // (sleep timer fires at SLEEP_TIMEOUT - IDLE_TIMEOUT = 29500ms after idle)
      // We advanced 600 + 10000 = 10600ms total, not enough for sleep
      expect(sm.getState()).toBe('waiting');

      // New output resets the state
      sm.feed('yes');
      expect(sm.getState()).toBe('talking');
    });

    it('realtime error overrides settled warning text', () => {
      sm.feed('Error: Warning: something');
      // Error is realtime and higher priority
      expect(sm.getState()).toBe('error');
    });

    it('settled pattern priority: warning > testing > working > waiting', () => {
      // If buffer has both warning and testing, warning wins (first in array)
      sm.feed('Warning: PASS test suites');
      vi.advanceTimersByTime(600);
      expect(sm.getState()).toBe('warning');
    });
  });
});
