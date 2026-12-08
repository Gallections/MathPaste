# Math Paste (2.1.0)

[![Available on the Chrome Web Store](https://img.shields.io/badge/Chrome%20Web%20Store-Install%20Math%20Paste-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)](https://chromewebstore.google.com/detail/math-paste/klkkpojhdgbmkelmimcceifbpknnimoi)

Copy math from any web page and paste it perfectly into your notes, papers and docs: Obsidian, LaTeX, Typst, Word and more.

Math Paste turns the equations you copy back into the real math behind them, in the format your app expects. It works on AI chatbots, Wikipedia, arXiv, Stack Exchange, Google AI Mode and any other page that renders math with KaTeX, MathJax or MathML.

**Highlights**
- **Exact LaTeX, not a lookalike.** It reads the source behind each equation. When a page doesn't keep one, it rebuilds the LaTeX from the rendered math, checked against thousands of real equations (`npm run regression`).
- **Copy whole answers.** Paragraphs, lists, bold text and line breaks come along with the math; citation chips and hidden page clutter stay behind.
- **Sloppy selections still work.** Start or end mid-equation and you still get the whole equation.
- **Site shortcuts expanded.** Custom commands such as ProofWiki's `\R` become standard LaTeX.
- **Real Word equations.** The Word format pastes native, editable equations.
- **Honest about edge cases.** Approximated or unconverted equations are flagged on the pill, never passed off as exact.
- **Nine output formats**, switchable in one click.

**How it works:**
1. Open any page with math in Chrome
2. Hover over the floating pill to pick your target format
3. Copy as usual: one equation, a paragraph, or a whole answer
4. Paste — it's already formatted correctly

Lightweight, zero external dependencies, and fully isolated so it never interferes with the page.

## Demo
Video Demo: [🎥 Watch on YouTube](https://www.youtube.com/watch?v=m4J2uIUJ6IE)

## Screenshots

<p align="center">
  <img src="https://lh3.googleusercontent.com/yRVwO0ezrzKCvJh5UPN-xrdLuzK3x_RcDXxtudHM4CwY3chG_XRjZnhkTDo0yZNkV_fZ5-r05BbC0bK2vzdpDcVYpMQ=s1280-w1280-h800" alt="Math Paste format selector panel open next to the floating pill on a ChatGPT conversation" width="720">
</p>
<p align="center"><em>Hover the pill to pick one of nine target formats.</em></p>

<p align="center">
  <img src="https://lh3.googleusercontent.com/ngXnuotPwxzaAlQxyro7UxRNrSvq2eRohBzoR9rs2lgSq5GINB6DZOaFGrJxzVzDlbEoTuzju8gAr7QzKHqxLzX60Qs=s1280-w1280-h800" alt="Selecting a Fourier series answer on ChatGPT with the Math Paste pill set to MathJax" width="720">
</p>
<p align="center"><em>Select and copy as usual — the pill shows the active format (here, MathJax).</em></p>

## Table of Contents
- [Demo](#demo)
- [Screenshots](#screenshots)
- [Getting Started](#getting-started)
  - [Chrome Extension](#chrome-extension)
  - [Install from Source](#install-from-source)
- [Usage](#usage)
- [Supported Sites](#supported-sites)
- [Accuracy & warnings](#accuracy--warnings)
- [Supported Formats](#supported-formats)
- [Development](#development)
- [Tech Stack](#tech-stack)

## Getting Started
Math Paste v2.1.0 is available on the Chrome Web Store, or you can install it manually from source.

### Chrome Extension
**[Install Math Paste from the Chrome Web Store](https://chromewebstore.google.com/detail/math-paste/klkkpojhdgbmkelmimcceifbpknnimoi)** — one click, and it updates automatically.

### Install from Source

1. Clone the repository

```bash
git clone https://github.com/Gallections/MathPaste.git
cd MathPaste
```

2. Install dependencies and build

```bash
npm install
npm run build
```

3. Open `chrome://extensions/` in Chrome and enable **Developer Mode**

4. Click **Load unpacked** and select the `dist/` folder (NOT the project root)

5. The extension icon will appear in your toolbar — you're ready to go!

> **Tip:** Run `npm run dev` during development for automatic rebuilds on save.

## Usage

### User Guide
1. Open any page with math in Chrome: ChatGPT, Claude, Wikipedia, arXiv, Stack Exchange, Google AI Mode and more.
2. The Math Paste floating pill appears automatically near the top-right corner. Drag it anywhere on the page if it's in the way.
3. Hover over the pill to open the format selector panel.
4. Select your target format (Obsidian, LaTeX, Word, etc.). Your choice is remembered across tabs and sessions.
5. Copy from the page — a single equation or a whole answer. Math Paste converts every equation in the selection and keeps the surrounding text, lists and line breaks. Partial selections that cut through an equation still yield the whole equation.
6. Paste into your notebook app. The math will be formatted correctly.
7. Press **`Alt+Shift+M`** to turn math conversion on/off.

### Settings
Click the Math Paste icon in the Chrome toolbar to open the popup. From there you can open the docs, and under **Settings**:
- **Appearance** — Light, Dark, or System theme.
- **Math Paste** — turn math conversion on/off (same as `Alt+Shift+M`).
- **Floating pill** — show or hide the on-page format picker.

### Already-Open Tabs
Math Paste connects to tabs that are already open when you install or reload it — no refresh needed. It can't run on Chrome's own pages (`chrome://`), the Chrome Web Store, built-in PDF viewers, or local files.

### Common Issues
- If the extension stops responding, reload it from `chrome://extensions/`; open tabs reconnect on their own.
- If the pill is gone, check that **Floating pill** is enabled in the popup's Settings (the pill's ✕ only hides it on the current page).
- If copies come through unconverted, make sure **Math Paste** is enabled in Settings — `Alt+Shift+M` may have turned it off.

## Supported Sites

Math Paste recognises the renderer behind the equations, so it works on any site using one of these families, not just the examples listed.

**Exact LaTeX recovery**

| Family | Examples |
|---|---|
| KaTeX chatbots | ChatGPT, Claude, Gemini, Perplexity, DeepSeek, Grok |
| KaTeX documents | Brilliant |
| MathML with TeX source | arXiv HTML (LaTeXML), nLab (itex), GitHub |
| MathJax 2 | Stack Exchange network (Math SE, MathOverflow, Physics SE, and more), SciPy docs |
| Wikipedia | Wikipedia and other MediaWiki math |
| Google AI Mode | Google search AI answers and AI Overviews |
| MathJax 4 | ProofWiki, LibreTexts, Paul's Online Notes, Overleaf docs |
| MathJax 3 | Jupyter Book, many blogs (read through a small in-page helper) |
| Image math | WordPress.com, CodeCogs, QuickLaTeX images |

Site-specific macros (for example ProofWiki's `\R`) are expanded to standard LaTeX; any that can't be resolved are flagged.

**Approximate conversion:** MathML-only pages (OpenStax, Khan Academy) and KaTeX output that carries no LaTeX source are converted from the rendered structure. Common math comes through well, but it is not guaranteed to match the author's original LaTeX.

**Not supported:** canvas or MathQuill editors (Desmos, Symbolab), Wolfram MathWorld (equations are images, not LaTeX), and equations inside iframes (Math Paste runs in the top frame only). Notion is untested.

## Accuracy & warnings

When a copy is not an exact recovery, Math Paste tells you:

- **"N of M equations approximated"** — some equations were rebuilt from rendered structure rather than read from their LaTeX source.
- **"N equations not converted — copied as shown"** — those equations were left as the page displays them.

The warning appears on the floating pill, or as a brief toast if the pill is hidden. Fully exact copies show nothing.

## Supported Formats

| Format | Syntax | Target app |
|---|---|---|
| **Obsidian** | `$…$` / `$$…$$` | Obsidian |
| **LaTeX** | raw LaTeX | LaTeX editors |
| **MathJax** | `\(…\)` / `\[…\]` | Web / MathJax |
| **Typst** | `$ … $` | Typst (0.14 or newer) |
| **MediaWiki** | `<math>…</math>` | Wikipedia / MediaWiki |
| **AsciiMath** | ASCII notation | AsciiMath renderers |
| **Markdown** | `$…$` + `**bold**` etc. | Any Markdown editor |
| **Word** | MathML (native equation) | Microsoft Word |
| **None** | — | Passthrough (no conversion) |

Typst output is a real LaTeX-to-Typst conversion. Some symbol names (`chevron.l`/`chevron.r`, `plus.o`, `planck`) require Typst 0.14 or newer. Word output uses the page's own MathML when it has one.

## Development

```bash
npm run dev       # rebuild dist/ on save
npm test          # run the Vitest suite
npm run lint      # ESLint
npm run live-check  # build, then test real sites in Chromium (first run: npx playwright install chromium)
npm run package   # build and zip for the Chrome Web Store
```

## Tech Stack
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white)
![Chrome Extension](https://img.shields.io/badge/Chrome%20Extension-4285F4?style=for-the-badge&logo=googlechrome&logoColor=white)
![Manifest v3](https://img.shields.io/badge/Manifest%20v3-000000?style=for-the-badge&logo=json&logoColor=white)
![Vite](https://img.shields.io/badge/Vite-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![Clipboard API](https://img.shields.io/badge/Clipboard%20API-5C2D91?style=for-the-badge&logo=googlechrome&logoColor=white)
