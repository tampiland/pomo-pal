# Pomo Pal

A tiny always-on-top Pomodoro timer with a pixel art companion. Built with Electron.

## Features

- **Auto-pilot via screen lock** — Lock your screen to take a break. Unlock after 5+ minutes and a new focus session starts automatically. Brief locks (<5 min) resume where you left off.
- **Compact mode** — Collapses to just the timer a few seconds into focus. Expands on hover or 5 minutes before the session ends.
- **Cumulative long breaks** — After 2 hours of actual focus time, your next break is a 15-minute long break instead of 5 minutes.
- **Pixel art character** — Animated buddy that works at a desk during focus, stretches during breaks, sleeps when paused, and celebrates on long breaks.
- **Pixel font timer** — Bitmap-rendered time display matching the retro aesthetic.
- **Draggable** — Drag the widget anywhere on screen.
- **Corner presets** — Right-click to position top-left or bottom-right (remembered between sessions).

## Install

```bash
git clone https://github.com/tampiland/pomo-pal.git
cd pomo-pal
npm install
npm start
```

## Usage

| Action | Effect |
|---|---|
| **Click** | Pause / resume |
| **Double-click** | Skip to next phase |
| **Right-click** | Context menu (Reset, Position, Quit) |
| **Drag** | Move the widget |
| **Lock screen** | Pause timer |
| **Unlock (< 5 min)** | Resume timer |
| **Unlock (≥ 5 min)** | Start new focus session |

## License

[MIT](LICENSE)
