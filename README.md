# FramePin

A portable, local-first storyboard sketching and visual annotation desktop app for Windows 11, designed to feed structured spatial feedback directly to AI coding and creative agents.

Built with **Tauri 2.x (Rust)** + **React 19** + **TypeScript** + **Tailwind CSS** + **Zustand** + **Excalidraw** (forked from [`tyrchen/excaliapp`](https://github.com/tyrchen/excaliapp)).

---

## Core Workflow

1. **Pick or link a Project:** Use built-in portable projects inside `FramePin_data/projects/` (defaults to `Scratchpad`), or link any external workspace folder (e.g., your project's `storyboards/` folder).
2. **Sketch or import frames:**
   - Create fixed-size blank slides (`16:9` 1920×1080, `9:16` 1080×1920, `1:1` 1080×1080, or custom size).
   - Paste screenshots directly as new slides with **`Ctrl+Shift+V`** (or click **Paste**), or drag-and-drop `.png` / `.jpg` / `.jpeg` / `.webp` files from Windows Explorer.
   - Sketch over or alongside frames using Excalidraw's full drawing toolset.
3. **Annotate with Pins & Bounding Boxes:**
   - **Right-click** on the canvas to drop a numbered coordinate **Pin** (`#1`).
   - **Right-drag** (`>= 5px`) to draw a numbered **Bounding Box** (`#2`).
   - Hold **`Shift + Right-click`** to pass through to Excalidraw's native context menu.
4. **Export & Copy for AI:**
   - Click **Copy All**, **Copy Slide**, or **Copy & Clear**.
   - FramePin flushes your active strokes and `session.json` to disk, renders artboard-cropped PNG snapshots into `<project>\.exports\` (with optional high-contrast `#1` / `#2` markers burned onto `<slide>_pins.png`), and copies one clean, agent-ready prompt block to your clipboard.

---

## Features

- **100% Portable Windows Data (`FramePin_data/`):** Stores `config.json` and `projects/` right next to `FramePin.exe` (never writes core app state to `%APPDATA%` or `localStorage`).
- **Linked Workspace Folders & Two-Way Sync:** Point a project at any local folder; external renders dropped in are discovered automatically, and overwritten images hot-reload behind your existing pins and strokes.
- **Flexible Dockable Workspace:** Move **Slides** and **Comments** to Left, Right, Stacked (with vertical splitter), or Collapsed rails; all panel sizes, window bounds (monitor-validated), and Always-on-Top state persist in `config.json`.
- **Fixed-Resolution Artboards:** Darkened outer matte around `(0, 0, width, height)`, lazy strokes-only `.excalidraw` sidecars (never embeds base64 images), **Onion Skin** (20% previous slide overlay), **Bg Dim** (`0–80%`), **Fit Frame (`Ctrl+0`)**, and a visual-only **Dark/Light** blank artboard toggle (exports clean white paper for AI agents).
- **Drawing Tablet & Screen Tablet Ready:** Full stylus pressure support, `touch-action: none`, optional **Pin Mode** toggle (pen-tap pinning without right-click), and **Palm Reject** (`Touch = Pan/Zoom` while stylus continues drawing).
- **Rich Comments HUD:**
  - `This (N)` / `All (M)` scope toggle, live `XY` cursor coordinate readout, and `Burn` pins toggle (default ON).
  - Per-slide include/exclude checkboxes in the Slides Gallery and per-slide general context notes.
  - **`Go`** button on every comment card to jump slides, focus the viewport, and pulse-highlight the marker.
  - Drag pins to reposition, drag box corners to resize, inline edit, renumber on delete, and recover cleared comments anytime with a persistent **`Undo Clear`** button.

---

## Portable Data Layout

```text
FramePin.exe
FramePin_data/
├── config.json
└── projects/
    └── Scratchpad/
        ├── session.json
        ├── 01_slide.excalidraw
        └── .exports/                  # Excluded from slide gallery
            ├── thumbs/
            │   └── 01_slide.thumb.png
            ├── 01_slide.png           # Clean artboard + strokes
            └── 01_slide_pins.png      # With burned-in #1/#2 markers
```

For **Linked External Projects**, `session.json` and `.exports/` live directly inside the linked folder.

### Example Clipboard Output

```text
FramePin Project: YouTube-Video-Studio (2 slides, 3 comments)

=== Slide 1: 01_intro (1920x1080) ===
Image: C:\Users\revis\art\YouTube-Video-Studio\storyboards\.exports\01_intro_pins.png
Note: Beat 1 — mascot slides in from left, 1.5s

#1 [PIN] x=420, y=310 (21.9%, 28.7%)
Mascot enters here, snappy ease-out

#2 [BOX] x=980..1540, y=200..640 (51.0%..80.2%, 18.5%..59.3%)
Place feature card here, fade in 0.3s after #1
```

---

## Shortcuts & Controls

| Action | Shortcut / Gesture |
| --- | --- |
| Drop numbered Pin | `Right-click` on canvas (or tap in **Pin Mode**) |
| Draw numbered Bounding Box | `Right-drag` on canvas (`>= 5px`) |
| Excalidraw native context menu | `Shift + Right-click` |
| Cancel active box drag / close popover | `Escape` |
| Paste clipboard image as new slide | `Ctrl + Shift + V` |
| Paste onto active Excalidraw canvas | `Ctrl + V` |
| Save active slide immediately | `Ctrl + S` |
| Fit artboard frame in view | `Ctrl + 0` |
| Previous / Next slide | `PageUp` / `PageDown` |

---

## Development & Building

### Prerequisites
- [Node.js](https://nodejs.org/) 22+
- [Rust](https://www.rust-lang.org/) (stable MSVC toolchain on Windows)
- Windows 11 with Microsoft Edge WebView2 Runtime (pre-installed on Windows 11)

### Commands

```powershell
# Install frontend dependencies
npm install

# Run in development mode (uses <repo>\FramePin_data\)
npm run tauri dev

# Run Rust unit tests
cargo test --manifest-path src-tauri/Cargo.toml

# Run TypeScript check and Vitest unit tests
npm run typecheck
npm run test:run

# Build portable standalone Windows executable (no installer)
npm run tauri -- build --no-bundle
```

The standalone executable is written to:
`src-tauri/target/release/FramePin.exe`

---

## Acknowledgments

- Forked from [`tyrchen/excaliapp`](https://github.com/tyrchen/excaliapp)
- Powered by [Excalidraw](https://excalidraw.com/) and [Tauri](https://tauri.app/)

## License

MIT License — see [LICENSE](LICENSE) if present, or upstream repository terms.
