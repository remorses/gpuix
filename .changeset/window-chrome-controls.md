---
"@gpuix/native": minor
"@gpuix/react": minor
"@gpuix/solid": minor
---

Add the native window-chrome methods needed to draw client-side titlebars on compositors that require them: `closeWindow()`, `startWindowMove()`, `startWindowResize(edge)`, and `getWindowState()` (decorations, tiling, supported controls, maximized, fullscreen, active). `closeWindow()` goes through `remove_window`, so closing the last window still unmounts the UI root before exit.

Refs #49, #117
