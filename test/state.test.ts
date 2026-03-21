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
    sm.feed('Hello world');
    expect(sm.getState()).toBe('typing');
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

  it('transitions to idle after 500ms of no output', () => {
    sm.feed('Hello world');
    expect(sm.getState()).toBe('typing');

    vi.advanceTimersByTime(600);
    expect(sm.getState()).toBe('idle');
  });

  it('calls onStateChange callback with correct StateEvent', () => {
    sm.feed('Hello world');

    // Callback is debounced — advance past the debounce window
    vi.advanceTimersByTime(150);

    expect(onChange).toHaveBeenCalledTimes(1);
    const event = onChange.mock.calls[0][0];
    expect(event.prev).toBe('idle');
    expect(event.next).toBe('typing');
    expect(typeof event.timestamp).toBe('number');
  });

  it('destroy() cleans up timers', () => {
    sm.feed('Hello world');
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
});
