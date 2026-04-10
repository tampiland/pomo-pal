// ── Pure timer logic (no DOM / Electron dependencies) ───────────────

const FOCUS_MS           = 25 * 60 * 1000;
const SHORT_MS           =  5 * 60 * 1000;
const LONG_MS            = 15 * 60 * 1000;
const LONG_BREAK_MS      = 2 * 60 * 60 * 1000; // 2 hrs cumulative focus → long break
const BREAK_THRESHOLD_MS = 5 * 60 * 1000;       // lock ≥5 min = real break

function createTimer() {
  const state = {
    phase: 'focus',       // 'focus' | 'break'
    remaining: FOCUS_MS,
    paused: false,
    lastTick: Date.now(),
    totalFocusMs: 0,
    focusStartedAt: Date.now(),
    lockTimestamp: null,
  };

  function flushFocus(now) {
    if (state.phase === 'focus' && !state.paused) {
      state.totalFocusMs += now - state.focusStartedAt;
      state.focusStartedAt = now;
    }
  }

  function startFocusPhase(now) {
    state.phase = 'focus';
    state.remaining = FOCUS_MS;
    state.focusStartedAt = now;
    state.paused = false;
  }

  /** Returns { transitioned, newPhase, isLong, label } or null */
  function nextPhase(now) {
    if (state.phase === 'focus') {
      flushFocus(now);
      const isLong = state.totalFocusMs >= LONG_BREAK_MS;
      state.phase = 'break';
      state.remaining = isLong ? LONG_MS : SHORT_MS;
      const label = isLong ? 'Long break' : 'Short break';
      if (isLong) state.totalFocusMs = 0;
      return { newPhase: 'break', isLong, label, remaining: state.remaining };
    } else {
      startFocusPhase(now);
      return { newPhase: 'focus', isLong: false, label: 'focus', remaining: state.remaining };
    }
  }

  function reset(now) {
    state.totalFocusMs = 0;
    state.lockTimestamp = null;
    startFocusPhase(now);
  }

  /** Returns { transitioned, result } where result is the nextPhase return if a transition happened */
  function tick(now) {
    let result = null;
    if (!state.paused) {
      state.remaining -= (now - state.lastTick);
      if (state.remaining <= 0) {
        state.remaining = 0;
        result = nextPhase(now);
      }
    }
    state.lastTick = now;
    return result;
  }

  function togglePause(now) {
    if (!state.paused) {
      flushFocus(now);
    }
    state.paused = !state.paused;
    if (!state.paused && state.phase === 'focus') {
      state.focusStartedAt = now;
    }
    state.lastTick = now;
    return state.paused;
  }

  /**
   * Handle screen lock event.
   * Returns { action, ... } describing what happened.
   */
  function handleLock(now) {
    flushFocus(now);
    state.lockTimestamp = now;
    state.paused = true;
    return { action: 'locked' };
  }

  /**
   * Handle screen unlock event.
   * Returns { action: 'real-break' | 'brief-interruption' | 'phase-ended', ... }
   */
  function handleUnlock(now) {
    const lockDuration = state.lockTimestamp ? now - state.lockTimestamp : 0;
    state.lockTimestamp = null;
    state.lastTick = now;

    if (lockDuration >= BREAK_THRESHOLD_MS) {
      const earnedLong = state.totalFocusMs >= LONG_BREAK_MS;
      if (earnedLong) state.totalFocusMs = 0;
      startFocusPhase(now);
      return { action: 'real-break', earnedLong };
    } else {
      state.remaining -= lockDuration;
      if (state.remaining <= 0) {
        state.remaining = 0;
        state.paused = false;
        const result = nextPhase(now);
        return { action: 'phase-ended', ...result };
      } else {
        state.focusStartedAt = now;
        state.paused = false;
        return { action: 'brief-interruption', remaining: state.remaining };
      }
    }
  }

  return { state, flushFocus, startFocusPhase, nextPhase, reset, tick, togglePause, handleLock, handleUnlock };
}

function fmt(ms, paused) {
  const s = Math.ceil(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  if (paused) {
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return mm > 0 ? `${mm} min` : `${ss} sec`;
}

/**
 * Determine whether the widget should be in compact mode.
 * Pure function — no side effects.
 */
function shouldCompact(phase, paused, compactAllowed, remaining, expandBefore, hovered) {
  const wantCompact = phase === 'focus' && !paused && compactAllowed && remaining > expandBefore;
  return wantCompact && !hovered;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    FOCUS_MS, SHORT_MS, LONG_MS, LONG_BREAK_MS, BREAK_THRESHOLD_MS,
    createTimer, fmt, shouldCompact,
  };
}
