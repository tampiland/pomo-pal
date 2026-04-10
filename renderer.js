// ── PICO-8 inspired palette ──────────────────────────────────────────
const P = {
  black:      '#1d1627',
  darkPurple: '#3b2854',
  darkBlue:   '#29366f',
  darkGreen:  '#2a5e3f',
  brown:      '#ab5236',
  darkGrey:   '#5f574f',
  grey:       '#c2c3c7',
  white:      '#fff1e8',
  red:        '#ff004d',
  orange:     '#ffa300',
  yellow:     '#ffec27',
  green:      '#00e436',
  blue:       '#29adff',
  indigo:     '#83769c',
  pink:       '#ff77a8',
  peach:      '#ffccaa',
};

// ── Timer state ──────────────────────────────────────────────────────
const FOCUS_MS          = 25 * 60 * 1000;
const SHORT_MS          =  5 * 60 * 1000;
const LONG_MS           = 15 * 60 * 1000;
const LONG_BREAK_MS     = 2 * 60 * 60 * 1000; // 2 hrs cumulative focus → long break
const BREAK_THRESHOLD_MS = 5 * 60 * 1000;      // lock ≥5 min = real break

let phase        = 'focus';   // 'focus' | 'break'
let remaining    = FOCUS_MS;
let paused       = false;
let lastTick     = Date.now();

// Autopilot Pomodoro state
let totalFocusMs   = 0;       // cumulative focus time accumulator
let focusStartedAt = Date.now(); // when current focus segment began
let lockTimestamp  = null;     // when screen was locked

const phaseEl    = document.getElementById('phase');
const pausedEl   = document.getElementById('paused-hint');
const canvas     = document.getElementById('sprite');
const ctx        = canvas.getContext('2d');
const timerCanvas = document.getElementById('timer-canvas');
const timerCtx    = timerCanvas.getContext('2d');

// ── Pixel font (3×5 glyphs, variable width) ────────────────────────
const GLYPH = {
  '0': ['111','101','101','101','111'],
  '1': ['010','110','010','010','111'],
  '2': ['111','001','111','100','111'],
  '3': ['111','001','111','001','111'],
  '4': ['101','101','111','001','001'],
  '5': ['111','100','111','001','111'],
  '6': ['111','100','111','101','111'],
  '7': ['111','001','010','010','010'],
  '8': ['111','101','111','101','111'],
  '9': ['111','101','111','001','111'],
  ':': ['0','1','0','1','0'],
  ' ': ['00','00','00','00','00'],
  'm': ['10001','11011','10101','10001','10001'],
  'i': ['1','0','1','1','1'],
  'n': ['110','101','101','101','101'],
  's': ['111','100','111','001','111'],
  'e': ['111','100','110','100','111'],
  'c': ['111','100','100','100','111'],
};

let lastTimerText  = '';
let lastTimerColor = '';

function drawPixelText(text, color) {
  if (text === lastTimerText && color === lastTimerColor) return;
  lastTimerText = text;
  lastTimerColor = color;

  timerCtx.clearRect(0, 0, timerCanvas.width, timerCanvas.height);
  timerCtx.fillStyle = color;

  let totalW = 0;
  for (const ch of text) {
    const g = GLYPH[ch];
    if (!g) continue;
    if (totalW > 0) totalW += 1; // 1px gap between glyphs
    totalW += g[0].length;
  }

  let x = Math.floor((timerCanvas.width - totalW) / 2);
  const y = 1;

  for (const ch of text) {
    const g = GLYPH[ch];
    if (!g) continue;
    const w = g[0].length;
    for (let row = 0; row < 5; row++) {
      for (let col = 0; col < w; col++) {
        if (g[row][col] === '1') {
          timerCtx.fillRect(x + col, y + row, 1, 1);
        }
      }
    }
    x += w + 1;
  }
}

// ── Compact / expand ────────────────────────────────────────────────
const COMPACT_DELAY  = 3000;            // 3 sec after focus starts
const EXPAND_BEFORE  = 5 * 60 * 1000;  // expand 5 min before focus ends

let compact          = false;
let hovered          = false;
let compactAllowed   = false;
let compactTimeout   = null;

function setCompact(want) {
  if (compact === want) return;
  compact = want;
  container.classList.toggle('compact', compact);
  container.classList.toggle('expanded', !compact);
}

function scheduleCompact() {
  clearTimeout(compactTimeout);
  compactAllowed = false;
  compactTimeout = setTimeout(() => { compactAllowed = true; }, COMPACT_DELAY);
}

function cancelCompact() {
  clearTimeout(compactTimeout);
  compactAllowed = false;
}

// ── Audio (Web Audio API chime) ──────────────────────────────────────
let audioCtx;
function playChime() {
  if (!audioCtx) audioCtx = new AudioContext();
  const now = audioCtx.currentTime;
  // Two-tone chime
  [523.25, 659.25].forEach((freq, i) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.18, now + i * 0.15);
    gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.15 + 0.6);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(now + i * 0.15);
    osc.stop(now + i * 0.15 + 0.7);
  });
}

// ── Shared helpers ──────────────────────────────────────────────────
const BG_FOCUS = 'rgba(29, 22, 38, 0.88)';
const BG_BREAK = 'rgba(80, 20, 20, 0.88)';

function updateBackground() {
  container.style.background = phase === 'break' ? BG_BREAK : BG_FOCUS;
}

function flushFocus(now) {
  if (phase === 'focus' && !paused) {
    totalFocusMs += now - focusStartedAt;
    focusStartedAt = now;
  }
}

function startFocusPhase(now) {
  phase = 'focus';
  remaining = FOCUS_MS;
  focusStartedAt = now;
  paused = false;
  pausedEl.textContent = '';
  phaseEl.textContent = 'focus';
  updateBackground();
  scheduleCompact();
}

// ── Phase transitions ────────────────────────────────────────────────
function nextPhase() {
  playChime();
  if (phase === 'focus') {
    flushFocus(Date.now());

    const isLong = totalFocusMs >= LONG_BREAK_MS;
    phase = 'break';
    remaining = isLong ? LONG_MS : SHORT_MS;
    const label = isLong ? 'Long break' : 'Short break';
    pomo.notify('Pomo Pal', `Focus done! Time for a ${label.toLowerCase()}.`);
    phaseEl.textContent = label;
    if (isLong) totalFocusMs = 0;
    updateBackground();
    cancelCompact();
    // Launch fullscreen break overlay
    pomo.showBreakOverlay(remaining, isLong);
  } else {
    pomo.closeBreakOverlay();
    pomo.notify('Pomo Pal', 'Break over — time to focus!');
    startFocusPhase(Date.now());
  }
}

function resetTimer() {
  totalFocusMs = 0;
  lockTimestamp = null;
  pomo.closeBreakOverlay();
  startFocusPhase(Date.now());
}

// ── Format timer display ─────────────────────────────────────────────
function fmt(ms) {
  const s = Math.ceil(ms / 1000);
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  if (paused) {
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return mm > 0 ? `${mm} min` : `${ss} sec`;
}

// ── Tick ─────────────────────────────────────────────────────────────
function tick() {
  const now = Date.now();
  if (!paused) {
    remaining -= (now - lastTick);
    if (remaining <= 0) {
      remaining = 0;
      nextPhase();
    }
  }
  lastTick = now;
  const color = paused ? P.yellow : P.white;
  drawPixelText(fmt(remaining), color);
  // Sync timer to break overlay
  if (phase === 'break' && !paused) {
    pomo.syncBreakTimer(remaining);
  }
}

// ── Interaction ──────────────────────────────────────────────────────
const container = document.getElementById('container');

container.classList.add('expanded');
container.classList.add('corner-bottom');
container.addEventListener('mouseenter', () => { hovered = true; });
container.addEventListener('mouseleave', () => { hovered = false; });

// ── Drag vs click detection ──────────────────────────────────────────
const DRAG_THRESHOLD = 5;
let dragStartPos = null;
let dragged = false;

container.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  dragStartPos = { x: e.screenX, y: e.screenY };
  dragged = false;
  pomo.dragStart(e.screenX, e.screenY);
});

window.addEventListener('mousemove', (e) => {
  if (!dragStartPos) return;
  const dx = e.screenX - dragStartPos.x;
  const dy = e.screenY - dragStartPos.y;
  if (!dragged && Math.abs(dx) + Math.abs(dy) > DRAG_THRESHOLD) {
    dragged = true;
  }
  if (dragged) {
    pomo.dragMove(e.screenX, e.screenY);
  }
});

window.addEventListener('mouseup', () => {
  dragStartPos = null;
});

container.addEventListener('click', (e) => {
  if (dragged) { dragged = false; return; }
  const now = Date.now();
  if (!paused) {
    flushFocus(now);
  }
  paused = !paused;
  if (!paused && phase === 'focus') {
    focusStartedAt = now;
  }
  lastTick = now;
  pausedEl.textContent = paused ? '▌▌ paused' : '';
});

container.addEventListener('dblclick', (e) => {
  if (dragged) return;
  e.preventDefault();
  nextPhase();
});

container.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  pomo.showContextMenu();
});

pomo.onReset(() => resetTimer());

pomo.onCornerChange((c) => {
  container.classList.toggle('corner-top', c === 'top-left');
  container.classList.toggle('corner-bottom', c === 'bottom-right');
});

pomo.onScreenLock((locked) => {
  if (locked) {
    const now = Date.now();
    lockTimestamp = now;
    flushFocus(now);
    paused = true;
    pausedEl.textContent = '▌▌ locked';
  } else {
    const now = Date.now();
    const lockDuration = lockTimestamp ? now - lockTimestamp : 0;
    lockTimestamp = null;
    lastTick = now;

    if (lockDuration >= BREAK_THRESHOLD_MS) {
      // Real break taken — start fresh focus session
      const earnedLong = totalFocusMs >= LONG_BREAK_MS;
      if (earnedLong) {
        pomo.notify('Pomo Pal', 'Long break earned! Accumulator reset. Focusing!');
        totalFocusMs = 0;
      } else {
        pomo.notify('Pomo Pal', 'Welcome back — focusing!');
      }
      playChime();
      startFocusPhase(now);
    } else {
      // Brief interruption — count lock time as elapsed (timer keeps "running")
      remaining -= lockDuration;
      if (remaining <= 0) {
        remaining = 0;
        paused = false;
        nextPhase();
      } else {
        focusStartedAt = now;
        paused = false;
        pausedEl.textContent = '';
      }
    }
  }
});

// ── Pixel art drawing helpers ────────────────────────────────────────
function px(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

function drawRect(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

// ── Character sprites (drawn procedurally) ───────────────────────────
// The character is a small round creature (~16x16 logical px) drawn at
// the center of the 80x80 canvas using a 3x scale.

const S = 3; // pixel scale
const OX = 16, OY = 8; // origin offset in scaled coords

function drawBody(bx, by, bodyColor, eyeColor) {
  // Body (round blob)
  drawRect(bx + 3*S, by + 0*S, 10*S, 1*S, bodyColor);
  drawRect(bx + 2*S, by + 1*S, 12*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 2*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 3*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 4*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 5*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 6*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 1*S, by + 7*S, 14*S, 1*S, bodyColor);
  drawRect(bx + 2*S, by + 8*S, 12*S, 1*S, bodyColor);
  drawRect(bx + 3*S, by + 9*S, 10*S, 1*S, bodyColor);
  // Eyes
  drawRect(bx + 4*S, by + 4*S, 2*S, 2*S, P.white);
  drawRect(bx + 10*S, by + 4*S, 2*S, 2*S, P.white);
  drawRect(bx + 5*S, by + 5*S, 1*S, 1*S, eyeColor);
  drawRect(bx + 11*S, by + 5*S, 1*S, 1*S, eyeColor);
}

function drawFeet(bx, by) {
  drawRect(bx + 3*S, by + 10*S, 3*S, 1*S, P.brown);
  drawRect(bx + 10*S, by + 10*S, 3*S, 1*S, P.brown);
}

function drawDesk(by) {
  // Simple desk below character
  const dy = by + 11*S + 2;
  drawRect(2, dy, 76, S, P.brown);
  drawRect(6, dy + S, 4, 8, P.darkGrey);
  drawRect(70, dy + S, 4, 8, P.darkGrey);
  // Tiny laptop on desk
  drawRect(28, dy - 2*S, 24, 2*S, P.darkBlue);
  drawRect(28, dy - 2*S, 24, 1, P.blue);
}

// ── Animation states ─────────────────────────────────────────────────
let frame = 0;
const FPS = 6;
let frameAccum = 0;
let lastFrame = performance.now();
let lastDrawnFrame = -1;

function drawFocusFrame(f) {
  ctx.clearRect(0, 0, 80, 80);
  const bob = (f % 4 < 2) ? 0 : -1;
  const bx = OX, by = OY + bob;
  drawBody(bx, by, P.darkGreen, P.darkBlue);
  drawFeet(bx, by);
  // Closed-mouth concentration
  drawRect(bx + 6*S, by + 7*S, 4*S, 1, P.darkGrey);
  drawDesk(by);
}

function drawBreakFrame(f) {
  ctx.clearRect(0, 0, 80, 80);
  const cycle = f % 8;
  const bx = OX, by = OY;

  if (cycle < 4) {
    // Stretching arms up
    drawBody(bx, by, P.darkBlue, P.darkGreen);
    // Arms up
    drawRect(bx - 1*S, by + 1*S, 2*S, 1*S, P.darkBlue);
    drawRect(bx - 2*S, by + 0*S, 2*S, 1*S, P.darkBlue);
    drawRect(bx + 15*S, by + 1*S, 2*S, 1*S, P.darkBlue);
    drawRect(bx + 16*S, by + 0*S, 2*S, 1*S, P.darkBlue);
    drawFeet(bx, by);
    // Happy mouth
    drawRect(bx + 6*S, by + 7*S, 4*S, 1*S, P.peach);
  } else {
    // Yawning
    drawBody(bx, by, P.darkBlue, P.darkGreen);
    drawFeet(bx, by);
    // Open mouth (yawn)
    drawRect(bx + 6*S, by + 7*S, 4*S, 2*S, P.red);
    // Sleepy eyes (half closed)
    drawRect(bx + 4*S, by + 4*S, 2*S, 1*S, P.white);
    drawRect(bx + 10*S, by + 4*S, 2*S, 1*S, P.white);
  }
}

function drawDoneFrame(f) {
  ctx.clearRect(0, 0, 80, 80);
  const bounce = [0, -2, -4, -2, 0, 0, 0, 0];
  const by = OY + bounce[f % 8];
  const bx = OX + ((f % 4 < 2) ? -1 : 1);

  drawBody(bx, by, P.orange, P.red);
  drawFeet(bx, by);
  // Big smile
  drawRect(bx + 5*S, by + 7*S, 6*S, 1*S, P.yellow);
  drawRect(bx + 6*S, by + 8*S, 4*S, 1, P.yellow);

  // Sparkles
  if (f % 4 < 2) {
    px(10, 6, P.yellow);
    px(70, 10, P.yellow);
    px(60, 4, P.white);
  } else {
    px(14, 4, P.white);
    px(66, 8, P.yellow);
    px(50, 2, P.yellow);
  }
}

function drawPausedFrame(f) {
  ctx.clearRect(0, 0, 80, 80);
  const bx = OX, by = OY;
  drawBody(bx, by, P.indigo, P.darkPurple);
  drawFeet(bx, by);
  // Closed eyes (horizontal lines)
  drawRect(bx + 4*S, by + 5*S, 2*S, 1, P.white);
  drawRect(bx + 10*S, by + 5*S, 2*S, 1, P.white);
  // Neutral mouth
  drawRect(bx + 6*S, by + 7*S, 4*S, 1, P.grey);
  drawDesk(by);
  // Floating "z"s
  const z = f % 12;
  if (z < 4) {
    px(bx + 14*S, by - 1*S, P.grey);
  } else if (z < 8) {
    px(bx + 14*S, by - 1*S, P.grey);
    px(bx + 15*S, by - 3*S, P.indigo);
  } else {
    px(bx + 14*S, by - 1*S, P.grey);
    px(bx + 15*S, by - 3*S, P.indigo);
    px(bx + 16*S, by - 5*S, P.darkPurple);
  }
}

// ── Main loop ────────────────────────────────────────────────────────
function loop(ts) {
  requestAnimationFrame(loop);

  // Frame rate limiting
  const interval = 1000 / FPS;
  const dt = Math.min(ts - lastFrame, interval);
  lastFrame = ts;
  frameAccum += dt;
  if (frameAccum >= interval) {
    frameAccum -= interval;
    frame++;
  }

  tick();

  // Compact/expand decision
  const wantCompact = phase === 'focus' && !paused && compactAllowed && remaining > EXPAND_BEFORE;
  setCompact(wantCompact && !hovered);

  // Skip sprite redraw if frame hasn't changed
  if (frame === lastDrawnFrame) return;
  lastDrawnFrame = frame;

  if (paused) {
    drawPausedFrame(frame);
  } else if (phase === 'focus') {
    drawFocusFrame(frame);
  } else if (remaining > LONG_MS - 3000) {
    // Show celebration for first 3 seconds of long break
    drawDoneFrame(frame);
  } else {
    drawBreakFrame(frame);
  }
}

scheduleCompact();
requestAnimationFrame(loop);
