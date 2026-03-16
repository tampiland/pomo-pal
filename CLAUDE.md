# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Running the app

```bash
npm start          # launches the Electron overlay widget
```

There are no tests, linting, or build steps — it's a single `electron .` invocation.

## Architecture

Pomo Pal is a frameless, transparent Electron overlay (160×200 px), always on top, visible on all workspaces. Draggable. Position (top-left / bottom-right) is persisted in `~/Library/Application Support/pomo-pal/prefs.json`.

- **main.js** — Electron main process. Window creation, IPC handlers, screen lock/unlock forwarding, drag support, corner positioning with persistence.
- **preload.js** — Context bridge exposing the `pomo` API to the renderer with `contextIsolation: true`.
- **renderer.js** — All timer logic, state management, compact/expand behavior, and pixel-art animation.
- **index.html** — Layout and CSS. Container uses `position: absolute` with corner classes, `flex-end` overflow clipping for compact mode.

### Timer / state machine (renderer.js)

- **Phases**: `focus` (25 min) and `break` (5 min short / 15 min long).
- **Long break trigger**: cumulative *actual* focus time (`totalFocusMs`) reaches `LONG_BREAK_MS` (2 hours), then the accumulator resets.
- **Screen lock autopilot**: lock pauses and records timestamp. Unlock ≥5 min = completed break, auto-starts fresh focus with chime. Unlock <5 min = brief interruption, lock duration subtracted from remaining (timer "kept running").
- **Interactions**: click = pause/resume, double-click = skip phase, right-click = context menu (Reset / Position / Quit). Drag to reposition (5px threshold distinguishes from click).
- **Key helpers**: `flushFocus(now)` accumulates focus time, `startFocusPhase(now)` resets to focus — both used in multiple places to avoid duplication.

### Compact mode (renderer.js + index.html)

During focus, the widget collapses to 65px after 3 seconds (`COMPACT_DELAY`), showing only the timer and phase label. The sprite is clipped by CSS `overflow: hidden` on the container — no DOM changes, just a height class toggle. Expands on hover or when ≤5 min remains (`EXPAND_BEFORE`). Always expanded during breaks and when paused.

### Pixel art (renderer.js)

All sprites drawn procedurally on an 80×80 canvas at 3× pixel scale, 6 FPS. Four animation states: focus (green, bobbing at desk), break (blue, stretching/yawning), paused (purple/indigo, sleeping with floating z's), done (orange, bouncing celebration — first 3 sec of long break). Timer text rendered via bitmap pixel font on a separate canvas. Background color transitions between dark purple (focus) and dark red (break).

### IPC flow

```
renderer  →  notify, show-context-menu, drag-start, drag-move  →  main
main      →  screen-lock, reset, set-corner                    →  renderer
```
