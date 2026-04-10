const {
  FOCUS_MS, SHORT_MS, LONG_MS, LONG_BREAK_MS, BREAK_THRESHOLD_MS,
  createTimer, fmt, shouldCompact,
} = require('./timer');

// ── fmt() ────────────────────────────────────────────────────────────

describe('fmt', () => {
  test('shows "min" format when not paused and minutes > 0', () => {
    expect(fmt(25 * 60 * 1000, false)).toBe('25 min');
    expect(fmt(5 * 60 * 1000, false)).toBe('5 min');
    expect(fmt(61 * 1000, false)).toBe('1 min');  // ceil(61s/1000) = 61s → 1m 1s → "1 min"
  });

  test('shows "sec" format when not paused and under 1 minute', () => {
    expect(fmt(59 * 1000, false)).toBe('59 sec');
    expect(fmt(1000, false)).toBe('1 sec');
    expect(fmt(500, false)).toBe('1 sec');  // ceil(0.5) = 1
  });

  test('shows MM:SS format when paused', () => {
    expect(fmt(25 * 60 * 1000, true)).toBe('25:00');
    expect(fmt(5 * 60 * 1000, true)).toBe('05:00');
    expect(fmt(61 * 1000, true)).toBe('01:01');
    expect(fmt(1000, true)).toBe('00:01');
  });

  test('handles zero', () => {
    expect(fmt(0, false)).toBe('0 sec');
    expect(fmt(0, true)).toBe('00:00');
  });
});

// ── createTimer() initial state ──────────────────────────────────────

describe('createTimer initial state', () => {
  test('starts in focus phase with full duration', () => {
    const t = createTimer();
    expect(t.state.phase).toBe('focus');
    expect(t.state.remaining).toBe(FOCUS_MS);
    expect(t.state.paused).toBe(false);
    expect(t.state.totalFocusMs).toBe(0);
    expect(t.state.lockTimestamp).toBeNull();
  });
});

// ── nextPhase() ──────────────────────────────────────────────────────

describe('nextPhase', () => {
  test('focus → short break', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.focusStartedAt = now;
    const result = t.nextPhase(now);

    expect(result.newPhase).toBe('break');
    expect(result.isLong).toBe(false);
    expect(result.label).toBe('Short break');
    expect(t.state.phase).toBe('break');
    expect(t.state.remaining).toBe(SHORT_MS);
  });

  test('focus → long break when cumulative focus >= 2 hours', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.totalFocusMs = LONG_BREAK_MS;
    t.state.focusStartedAt = now; // no additional time to flush
    const result = t.nextPhase(now);

    expect(result.newPhase).toBe('break');
    expect(result.isLong).toBe(true);
    expect(result.label).toBe('Long break');
    expect(t.state.remaining).toBe(LONG_MS);
    expect(t.state.totalFocusMs).toBe(0); // reset after long break
  });

  test('break → focus', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.phase = 'break';
    t.state.remaining = 0;
    const result = t.nextPhase(now);

    expect(result.newPhase).toBe('focus');
    expect(t.state.phase).toBe('focus');
    expect(t.state.remaining).toBe(FOCUS_MS);
    expect(t.state.paused).toBe(false);
  });
});

// ── flushFocus() ─────────────────────────────────────────────────────

describe('flushFocus', () => {
  test('accumulates elapsed focus time', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.focusStartedAt = start;
    t.state.totalFocusMs = 0;

    t.flushFocus(start + 10000);
    expect(t.state.totalFocusMs).toBe(10000);
    expect(t.state.focusStartedAt).toBe(start + 10000);
  });

  test('does nothing when paused', () => {
    const t = createTimer();
    t.state.paused = true;
    t.state.totalFocusMs = 0;
    const start = t.state.focusStartedAt;

    t.flushFocus(start + 10000);
    expect(t.state.totalFocusMs).toBe(0);
  });

  test('does nothing during break phase', () => {
    const t = createTimer();
    t.state.phase = 'break';
    t.state.totalFocusMs = 5000;
    const start = t.state.focusStartedAt;

    t.flushFocus(start + 10000);
    expect(t.state.totalFocusMs).toBe(5000);
  });
});

// ── tick() ───────────────────────────────────────────────────────────

describe('tick', () => {
  test('decrements remaining time', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.lastTick = start;
    t.state.remaining = 10000;

    const result = t.tick(start + 1000);
    expect(result).toBeNull();
    expect(t.state.remaining).toBe(9000);
  });

  test('does not decrement when paused', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.lastTick = start;
    t.state.remaining = 10000;
    t.state.paused = true;

    t.tick(start + 1000);
    expect(t.state.remaining).toBe(10000);
  });

  test('triggers phase transition when remaining reaches zero', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.lastTick = start;
    t.state.remaining = 500;
    t.state.focusStartedAt = start;

    const result = t.tick(start + 1000);
    expect(result).not.toBeNull();
    expect(result.newPhase).toBe('break');
    expect(t.state.phase).toBe('break');
  });
});

// ── togglePause() ────────────────────────────────────────────────────

describe('togglePause', () => {
  test('pauses and flushes focus', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.focusStartedAt = start;
    t.state.totalFocusMs = 0;

    const paused = t.togglePause(start + 5000);
    expect(paused).toBe(true);
    expect(t.state.paused).toBe(true);
    expect(t.state.totalFocusMs).toBe(5000);
  });

  test('unpauses and resets focusStartedAt', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.paused = true;

    const paused = t.togglePause(now);
    expect(paused).toBe(false);
    expect(t.state.paused).toBe(false);
    expect(t.state.focusStartedAt).toBe(now);
  });

  test('unpausing during break does not set focusStartedAt', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.phase = 'break';
    t.state.paused = true;
    t.state.focusStartedAt = 12345;

    t.togglePause(now);
    // focusStartedAt should NOT be updated since we're in break phase
    expect(t.state.focusStartedAt).toBe(12345);
  });
});

// ── reset() ──────────────────────────────────────────────────────────

describe('reset', () => {
  test('resets all state to initial focus', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.phase = 'break';
    t.state.remaining = 1000;
    t.state.totalFocusMs = 500000;
    t.state.paused = true;
    t.state.lockTimestamp = now - 10000;

    t.reset(now);
    expect(t.state.phase).toBe('focus');
    expect(t.state.remaining).toBe(FOCUS_MS);
    expect(t.state.totalFocusMs).toBe(0);
    expect(t.state.paused).toBe(false);
    expect(t.state.lockTimestamp).toBeNull();
    expect(t.state.focusStartedAt).toBe(now);
  });
});

// ── handleLock / handleUnlock ────────────────────────────────────────

describe('screen lock/unlock', () => {
  test('lock pauses and records timestamp', () => {
    const t = createTimer();
    const now = Date.now();
    t.state.focusStartedAt = now - 5000;

    const result = t.handleLock(now);
    expect(result.action).toBe('locked');
    expect(t.state.paused).toBe(true);
    expect(t.state.lockTimestamp).toBe(now);
    expect(t.state.totalFocusMs).toBe(5000);
  });

  test('unlock after >= 5 min = real break, starts fresh focus', () => {
    const t = createTimer();
    const lockTime = Date.now();
    t.state.lockTimestamp = lockTime;
    t.state.paused = true;
    t.state.totalFocusMs = 50000;

    const unlockTime = lockTime + BREAK_THRESHOLD_MS + 1000; // 6 minutes later
    const result = t.handleUnlock(unlockTime);

    expect(result.action).toBe('real-break');
    expect(result.earnedLong).toBe(false);
    expect(t.state.phase).toBe('focus');
    expect(t.state.remaining).toBe(FOCUS_MS);
    expect(t.state.paused).toBe(false);
  });

  test('unlock after >= 5 min with enough focus = earned long break reset', () => {
    const t = createTimer();
    const lockTime = Date.now();
    t.state.lockTimestamp = lockTime;
    t.state.paused = true;
    t.state.totalFocusMs = LONG_BREAK_MS + 1000;

    const unlockTime = lockTime + BREAK_THRESHOLD_MS + 1000;
    const result = t.handleUnlock(unlockTime);

    expect(result.action).toBe('real-break');
    expect(result.earnedLong).toBe(true);
    expect(t.state.totalFocusMs).toBe(0);
  });

  test('unlock after < 5 min = brief interruption, timer kept running', () => {
    const t = createTimer();
    const lockTime = Date.now();
    t.state.lockTimestamp = lockTime;
    t.state.paused = true;
    t.state.remaining = 20 * 60 * 1000; // 20 min left

    const unlockTime = lockTime + 2 * 60 * 1000; // 2 min later
    const result = t.handleUnlock(unlockTime);

    expect(result.action).toBe('brief-interruption');
    expect(t.state.remaining).toBe(18 * 60 * 1000); // 18 min left
    expect(t.state.paused).toBe(false);
  });

  test('brief interruption that exhausts remaining triggers phase transition', () => {
    const t = createTimer();
    const lockTime = Date.now();
    t.state.lockTimestamp = lockTime;
    t.state.paused = true;
    t.state.remaining = 60 * 1000; // 1 min left
    t.state.focusStartedAt = lockTime;

    const unlockTime = lockTime + 2 * 60 * 1000; // 2 min later (< 5 min threshold)
    const result = t.handleUnlock(unlockTime);

    expect(result.action).toBe('phase-ended');
    expect(result.newPhase).toBe('break');
  });
});

// ── shouldCompact() ──────────────────────────────────────────────────

describe('shouldCompact', () => {
  const EXPAND_BEFORE = 5 * 60 * 1000;

  test('true during focus, not paused, allowed, enough time, not hovered', () => {
    expect(shouldCompact('focus', false, true, 10 * 60 * 1000, EXPAND_BEFORE, false)).toBe(true);
  });

  test('false during break', () => {
    expect(shouldCompact('break', false, true, 10 * 60 * 1000, EXPAND_BEFORE, false)).toBe(false);
  });

  test('false when paused', () => {
    expect(shouldCompact('focus', true, true, 10 * 60 * 1000, EXPAND_BEFORE, false)).toBe(false);
  });

  test('false when not allowed yet', () => {
    expect(shouldCompact('focus', false, false, 10 * 60 * 1000, EXPAND_BEFORE, false)).toBe(false);
  });

  test('false when remaining <= expandBefore', () => {
    expect(shouldCompact('focus', false, true, EXPAND_BEFORE, EXPAND_BEFORE, false)).toBe(false);
    expect(shouldCompact('focus', false, true, EXPAND_BEFORE - 1, EXPAND_BEFORE, false)).toBe(false);
  });

  test('false when hovered', () => {
    expect(shouldCompact('focus', false, true, 10 * 60 * 1000, EXPAND_BEFORE, true)).toBe(false);
  });
});

// ── Constants ────────────────────────────────────────────────────────

describe('constants', () => {
  test('FOCUS_MS is 25 minutes', () => {
    expect(FOCUS_MS).toBe(25 * 60 * 1000);
  });

  test('SHORT_MS is 5 minutes', () => {
    expect(SHORT_MS).toBe(5 * 60 * 1000);
  });

  test('LONG_MS is 15 minutes', () => {
    expect(LONG_MS).toBe(15 * 60 * 1000);
  });

  test('LONG_BREAK_MS is 2 hours', () => {
    expect(LONG_BREAK_MS).toBe(2 * 60 * 60 * 1000);
  });

  test('BREAK_THRESHOLD_MS is 5 minutes', () => {
    expect(BREAK_THRESHOLD_MS).toBe(5 * 60 * 1000);
  });
});

// ── Integration: full Pomodoro cycle ─────────────────────────────────

describe('full pomodoro cycle', () => {
  test('focus → break → focus round-trip', () => {
    const t = createTimer();
    const start = Date.now();
    t.state.focusStartedAt = start;
    t.state.lastTick = start;

    // Simulate focus ending
    t.state.remaining = 100;
    const r1 = t.tick(start + 200);
    expect(r1.newPhase).toBe('break');
    expect(t.state.phase).toBe('break');

    // Simulate break ending
    t.state.remaining = 100;
    t.state.lastTick = start + 200;
    const r2 = t.tick(start + 400);
    expect(r2.newPhase).toBe('focus');
    expect(t.state.phase).toBe('focus');
    expect(t.state.remaining).toBe(FOCUS_MS);
  });

  test('cumulative focus accumulates across multiple sessions', () => {
    const t = createTimer();
    let now = Date.now();
    t.state.focusStartedAt = now;

    // Flush 1 hour of focus
    t.flushFocus(now + 60 * 60 * 1000);
    expect(t.state.totalFocusMs).toBe(60 * 60 * 1000);

    // Transition to break, then back to focus
    now = now + 60 * 60 * 1000;
    t.nextPhase(now); // focus → break
    t.nextPhase(now); // break → focus
    t.state.focusStartedAt = now;

    // Flush another 1 hour
    t.flushFocus(now + 60 * 60 * 1000);
    expect(t.state.totalFocusMs).toBe(2 * 60 * 60 * 1000);

    // Next transition should be long break
    now = now + 60 * 60 * 1000;
    const result = t.nextPhase(now);
    expect(result.isLong).toBe(true);
    expect(t.state.remaining).toBe(LONG_MS);
    expect(t.state.totalFocusMs).toBe(0); // reset
  });
});
