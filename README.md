# Send to Supernote — Obsidian Plugin

Export any Obsidian note as a PDF directly into your locally-synced Supernote folder. Once synced, the PDF appears on your Supernote device for annotation and reading.

This is the companion to the Supernote → Obsidian OCR workflow — completing the loop in the other direction.

---

## Features

- Converts any Markdown note to a clean, readable PDF
- Strips YAML frontmatter by default (toggle in settings)
- Renders headings, paragraphs, lists, blockquotes, code blocks, and horizontal rules
- Resolves `[[wikilinks]]` to their display text (no broken links in the PDF)
- Three ways to trigger export:
  - **Command palette** → `Send to Supernote`
  - **Right-click** a note in the file explorer
  - **Three-dot menu** inside an open note

---

## Installation

### Prerequisites

- [Node.js](https://nodejs.org/) (v18 or later)
- npm

### Steps

1. **Copy the plugin folder** into your vault's plugins directory:
   ```
   <your-vault>/.obsidian/plugins/obsidian-to-supernote/
   ```

2. **Install dependencies and build:**
   ```bash
   cd <your-vault>/.obsidian/plugins/obsidian-to-supernote
   npm install
   npm run build
   ```
   This produces `main.js` in the same folder.

3. **Enable the plugin** in Obsidian:
   - Open **Settings → Community plugins**
   - Turn off Safe Mode if prompted
   - Find **Send to Supernote** and toggle it on

4. **Configure your Supernote folder:**
   - Go to **Settings → Send to Supernote**
   - Enter the full path to your locally-synced Supernote folder
   - Example: `/Users/yourname/Supernote/Document/Obsidian`

---

## Usage

Open any note and use one of:

| Method | How |
|---|---|
| Command palette | `Cmd+P` → type `Send to Supernote` |
| Right-click | Right-click the note in the file explorer |
| Editor menu | Click `⋯` in the top-right of an open note |

The PDF is saved as `<note name>.pdf` in your configured Supernote folder. If Supernote's sync client is running, it will appear on your device automatically.

---

## Settings

| Setting | Default | Description |
|---|---|---|
| Supernote sync folder | *(empty)* | Full local path to your Supernote sync folder |
| Include YAML frontmatter | Off | Include or strip the `---` frontmatter block |

---

## Rebuilding after edits

If you modify `main.ts`, rebuild with:
```bash
npm run build
```
Then reload Obsidian (or use the **Reload app without saving** command).

---

## Notes on PDF rendering

The PDF uses clean, unstyled output — Helvetica for body text, Courier for code blocks. It does not attempt to match your Obsidian theme. Obsidian callout syntax (`> [!note]`) is rendered as a plain blockquote.

Wikilinks (`[[Note Name]]` or `[[Note Name|Alias]]`) are rendered as their display text, since hyperlinks to Obsidian notes wouldn't be meaningful in a PDF on Supernote.
