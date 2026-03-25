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

  it('transitions to typing on normal text', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100); // let listening timeout expire → idle
    sm.feed('Hello world');
    // Feed processing is sampled — advance past the sample interval (50ms)
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('typing');
  });

  it('transitions to thinking on spinner chars', () => {
    sm.feed('⠋');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to thinking on thinking phases', () => {
    sm.feed('✢');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to thinking on keyword', () => {
    sm.feed('Thinking...');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');
  });

  it('transitions to idle after 500ms of no output', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100);
    sm.feed('Hello world');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('typing');

    vi.advanceTimersByTime(600);
    expect(sm.getState()).toBe('idle');
  });

  it('calls onStateChange callback with correct StateEvent', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100);
    onChange.mockClear();
    sm.feed('Hello world');

    // Advance past sample interval (50ms) + debounce (100ms)
    vi.advanceTimersByTime(200);

    expect(onChange).toHaveBeenCalledTimes(1);
    const event = onChange.mock.calls[0][0];
    expect(event.prev).toBe('idle');
    expect(event.next).toBe('typing');
    expect(typeof event.timestamp).toBe('number');
  });

  it('transitions to listening on human input', () => {
    sm.notifyHumanInput();
    expect(sm.getState()).toBe('listening');
  });

  it('listening returns to idle after timeout', () => {
    sm.notifyHumanInput();
    expect(sm.getState()).toBe('listening');

    vi.advanceTimersByTime(1100);
    expect(sm.getState()).toBe('idle');
  });

  it('listening does not override thinking', () => {
    sm.feed('⠋');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');

    sm.notifyHumanInput();
    expect(sm.getState()).toBe('thinking');
  });

  it('listening does not override typing', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100);
    sm.feed('Hello world');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('typing');

    sm.notifyHumanInput();
    expect(sm.getState()).toBe('typing');
  });

  it('thinking overrides listening', () => {
    sm.notifyHumanInput();
    expect(sm.getState()).toBe('listening');

    sm.feed('⠋');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');
  });

  it('destroy() cleans up timers', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100);
    sm.feed('Hello world');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('typing');

    // Flush debounce so the typing callback fires
    vi.advanceTimersByTime(150);
    onChange.mockClear();
    sm.destroy();

    // Advance timers well beyond idle threshold
    vi.advanceTimersByTime(60_000);

    // No further callbacks should have been invoked
    expect(onChange).not.toHaveBeenCalled();
  });

  // ── Startup suppression ────────────────────────────────────────────

  it('suppresses typing before first human input', () => {
    sm.feed('Welcome to Claude Code!');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('idle');
  });

  it('allows typing after first human input', () => {
    sm.notifyHumanInput();
    vi.advanceTimersByTime(1100); // listening timeout → idle
    sm.feed('Hello world');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('typing');
  });

  it('allows thinking patterns before first human input', () => {
    sm.feed('⠋');
    vi.advanceTimersByTime(60);
    expect(sm.getState()).toBe('thinking');
  });
});
