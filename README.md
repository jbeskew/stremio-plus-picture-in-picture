# Picture in Picture (Stremio Plus)

Pops the current video out into a small always-on-top mpv window you can drag to any monitor and resize.

- Button in the player bar (right after the Clipper's scissors if installed). Hotkey: **Alt+P** (changeable in settings). Alt+P or Esc inside the PiP window closes it.
- Opens on the monitor Stremio is on. Stremio pauses while PiP is open and resumes at the PiP position when you close it (both are settings).
- Generous resize zones along the window borders and corners; title/control bar size is the "Player bar size" setting.
- Nothing runs until you open PiP; Stremio's own player is never changed.

## Install
1. Copy `PictureInPicture.plugin.js` into Stremio Plus's `plugins` folder.
2. Download a Windows build of [mpv](https://mpv.io/installation/) and put `mpv.exe` in `helper\mpv\` (or have mpv on PATH).
3. Run `install.ps1` (builds `grip.exe` with the C# compiler that ships with Windows, adds a start-at-login shortcut for the small local helper on `127.0.0.1:47812`, and starts it). Requires Node.js.
4. Press Ctrl+R in Stremio.

## Settings
Player bar size, hotkey, window size (25/33/40% of screen), start corner, pause Stremio, resume on close.

Subtitles: uses the file's embedded subtitles; add-on subtitles are not forwarded.
