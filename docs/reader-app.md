# Reader app

The macOS and Windows app in `apps/desktop/` (Tauri 2 + PDF.js + React) opens an English or Japanese PDF, translates
it with the `pdf-translate` core with a progress bar, then shows the original and translated pages side by side with
synchronised scrolling, contents, search, the glossary, and reopening of earlier translations. The app has no backend
and no account: the model is chosen in Settings and the key either goes into a file the app manages for you or stays
in a configuration file you keep yourself (the same `.env` format as the [command line](cli.md#configuration)).

Installing from an installer is in the [README](../README.md#install); running from source and building installers are
in [development.md](development.md#desktop-app). The source layout and the app's contract with the core are in
[apps/desktop/README.md](../apps/desktop/README.md).

The app's interface is in Vietnamese; this page names its buttons and screens in English translation.

## Settings

On first launch, the welcome screen walks through the steps below; afterwards they are changed in Settings (the button
on the title bar, or Cmd+,), and changes apply only when you click Save:

- **Connection**, in one of two modes:
  - *Enter in the app* (the default for a new user): pick a provider (OpenRouter, OpenAI, Anthropic, Gemini, DeepSeek,
    Groq, Mistral) and a model, and paste the key. The list of providers and the suggested models, with their price per
    million tokens, come from the core's `catalog` command (LiteLLM's bundled price table); any model name can be typed
    instead, and "Save and list" asks the provider itself for the models it offers now. The last choice, **Other
    (OpenAI-compatible endpoint)**, takes a base URL (usually ending in `/v1`), a model and an optional key, which fits
    Ollama or LM Studio.
  - *Use a `.env` file*: the file that holds the key, in the `.env.example` format, chosen by hand. This is the
    behavior the app had before the first mode existed, unchanged.

  Either way the core's only source of configuration is the file passed as `--env-file` (the managed file, the chosen
  file, or `/dev/null`, `NUL` on Windows, when there is none); the app removes from the core's environment every
  `*_API_KEY`, `*_API_BASE`, `*_BASE_URL`, `PDF_TRANSLATE_*`, `LITELLM_*` and `UV_ENV_FILE` variable, so a `.env` file
  next to the PDF or at the repository root cannot change where the key or the model is sent.
- **Model**: used for both the translation pass and the review pass, passed through `--model`. In "Enter in the app"
  mode it is required and kept, with the provider and the base URL, in `settings.json` (never a key). In the `.env`
  mode, empty means `PDF_TRANSLATE_MODEL` from the file; `PDF_TRANSLATE_REVIEW_MODEL` and
  `PDF_TRANSLATE_GLOSSARY_MODEL` in the file still apply and are shown read-only. The review and glossary models cannot
  be set in "Enter in the app" mode: use the `.env` mode or the command line.
- **Review**: when off, the app passes `--no-review`.
- **Core path**: to make the app run the repository's code instead of the bundled core; see
  [development.md](development.md#installing-a-local-build).

"Save and check" and "Save and list" write the key before they run, because the key can only reach the core through
the file; every other change waits for Save, and closing Settings without Save drops it.

### Where the key is kept

In "Enter in the app" mode the keys are in one file the app writes, `secrets/model.env`, in the app's config
directory (`~/Library/Application Support/com.pdftranslate.reader/` on macOS, `~/.config/` equivalent on Linux) or, on
Windows, its local (not roaming) data directory. The file is an ordinary env file, rebuilt in full on every save: the
keys of every provider you have used (so switching back does not mean typing again) and, for "Other", the base URL and
its own key variable. It is created `0600` inside a `0700` directory on macOS and Linux, and each save writes a new
file and renames it over the old one. Windows has no such permission bits; the file relies on the access rules the
local data directory inherits from the user profile.

The key never travels back to the interface: Rust reads the file only to keep the other keys when it rewrites it, and
tells the interface just which variables hold a key ("Key saved", plus a Remove key button). The webview is denied any
read of that directory (`fs:scope` in `src-tauri/capabilities/default.json`), the core receives the path (never the key)
on its command line, and its output is redacted as before. Saving or removing a key restarts the reading assistant so it
picks up the new key at once.

Know the limits of this choice: the key sits on disk in plain text protected only by file permissions (no OS keychain),
so a backup of your user data (Time Machine, a profile backup) can contain it, and any program running as you can read
it. Use the `.env` mode if you prefer to keep the key in a place you manage.

With no model, no key (or no base URL for "Other"), or no managed file where the mode needs one, the Start translating
button is disabled and Settings says what is missing. The Rust side checks only whether a real key is present (ignoring
`#` lines and the placeholder value `DIEN-KEY`).

When the model or the key or the core is missing, the three-step welcome screen appears at start-up: choose how to
configure (enter it in the app, or pick or create a `.env` file), test the connection with `pdf-translate check`,
translate page 1 as a trial with an estimate. It can be reopened from Settings. A user who already has a `.env` file
chosen is not taken to it again, and nothing is copied from that file to the managed one: to change over, enter the key
once in Settings.

## Command lines the app runs

```text
pdf-translate translate <pdf> --progress-json --env-file <file or /dev/null> [--model M] [--pages P] [--no-review] [--ignore-cache]
pdf-translate translate <pdf> --progress-json --env-file <file or /dev/null> [--model M] [--no-review] --rebuild --out <translation dir>   # Rebuild
pdf-translate translate <pdf> --progress-json --env-file <file or /dev/null> [--model M] [--no-review] --append --pages <pages> --out <translation dir>   # Translate more
pdf-translate annotate <pdf> --notes <translation dir>/notes.json --side src|dst --out <file.pdf>                              # Export notes
```

The reading assistant runs `pdf-translate assist --stdio`; see [cli.md](cli.md#assist).

## Library and translating

- **Library.** The first screen is the Library: a grid of covers (built from page 1) of every document translated in
  or added to the app (translations made on the command line do not appear on their own). It has status filters, a
  search by title or author that ignores accents and case, a "Continue reading" row and three summary tiles for the
  month. An item whose source file is gone cannot be opened and has a Forget button (with Undo). The Library shows
  "N/total pages translated".
- **Opening.** Open a PDF (the Open PDF button, Cmd+O, or drag a file into the window) to open the reader; click
  Translate… → choose chapters (or type a page range) → Start. The Translate dialog always shows the estimated pages,
  time and money of that run; with nothing selected it translates the whole document. When it finishes the two panes
  open. The next time the same PDF is opened, the app finds the `<name>-vi/` directory next to it and opens both panes
  right away without calling the LLM, at the page you were reading.
- **Statistics.** The title bar has a Statistics button: cost per month, per pass, a model comparison and a table of
  figures, read from the `runs.jsonl` of the documents in the Library.

### Long books

- The Translate dialog lists chapters (level 1, expandable to level-2 sections) from the source PDF's outline; each
  chapter is marked translated, partly translated or not translated. Select one or more chapters and/or type a page
  range and the button reads "Translate N pages", appending to the same translation (fully translated chapters are
  locked; a book without an outline has only the page field).
- The estimate uses factors measured on the parts of the same book already translated with the same model; without
  them, factors measured on BERT (0.27 USD and 5.1 minutes for 62 710 characters); image pages are a rough estimate. An
  unknown price shows "price unknown".
- In the translation pane, an untranslated page shows the original page with a "This chapter is not translated" band
  and a "Translate this chapter" button that opens the Translate dialog with that chapter selected.
- Appends in the queue carry the page range captured when queued; two pending appends for the same book are merged,
  and "Rebuild" queues after an append (an append does not rebuild old pages).
- "Translate the whole thing again" on a book translated in several parts translates again only the translated pages
  (with an estimate) and leaves the untranslated ones alone.

How appending works in the core is in [translation-runs.md](translation-runs.md#long-books-translated-in-parts).

### Several files and the queue

- Choosing several files in the Open dialog, or dragging several files, only adds them to the Library (status "not
  translated") without translating: every translation goes through the Translate dialog with its estimate. Select
  several documents in the Library and click Translate… to open the batch dialog (an estimate per document and in
  total).
- The queue lives in the Library: the running document shows three steps (OCR when needed, extracting the glossary,
  translating and building the PDF), the elapsed and remaining time, and the money spent against the estimate. Stop has
  to be clicked twice; a waiting document can be removed (with Undo).
- A failed or stopped document becomes an error card with the cause, the number of pages translated, Open Settings,
  View log and Retry. Retry runs the same choices again, and the core reuses what the previous run already translated,
  so nothing is paid twice.
- One core runs at a time; meanwhile other documents can still be opened and read. When done, a "Translation
  finished" notification shows the amount spent and an Open button. The queue is not kept after the app quits.

## Editing the translation

- Click a paragraph on the translated side (or select text inside it) and choose "Edit translation". The dialog shows
  the source text and the raw translation with its placeholders (`{v1}`, `<style>` tags) as chips. Deleting a
  placeholder, changing a number or leaving it empty is reported immediately (naming exactly the missing or extra
  number) and saving is blocked (the same guard as the core).
- "Save and rebuild" (Cmd+Enter) saves, then rebuilds the PDF right away; to edit several paragraphs, click "Save edit"
  on each, then rebuild once.
- The Glossary tab edits the translation column in place, adds new terms, or reverts to pass 0's version.
- The status button on the title bar shows "Rebuild · N"; click it to preview the old → new list (unselect an item to
  cancel that edit) with an estimate, then build the PDF from the translation memory plus the edits (only paragraphs
  containing an edited term call the LLM), reopening at the page you were reading.
- If a rebuild fails or is cancelled, the old version stays intact. An edit the core refused gets a wavy underline on
  the page, the status button shows "N edits refused", and a card gives the reason with Edit again or Drop edit.
- While another file is translating, a rebuild jumps to the front of the queue. Edits survive Translate again, even
  with another model.

What the core does with the edits is in [cli.md](cli.md#--rebuild) and [file-formats.md](file-formats.md#overridesjson).

## Highlights, notes and the sidebar

- Selecting text on a page shows a floating bar: four highlight colours (yellow key point, blue needs review, red wrong
  translation, green memo), Note, Explain, Ask (and Edit translation on the translated side). H highlights with the
  colour used last, N opens the note box, E explains.
- Clicking a highlight opens the Note card to change its colour, write a note (Cmd+Enter saves) or remove the highlight
  (with Undo); Esc closes the card, clicking outside does not.
- The sidebar (icon column, Cmd+\\) has Contents, Search, Pages (thumbnails with dots in highlight colours), Translation
  (needs checking, review pass, cost per pass), Glossary, Notes (filter by colour; "Export PDF": choose the original or
  the translation and where to save, and the core writes a PDF with highlights in the right colours and notes as
  annotations to open in Preview) and Ask AI.

## Shortcuts

On Windows use Ctrl instead of Cmd; the reference sheet opens with Cmd+/ or ?.

Cmd+O open, Cmd+, Settings, Cmd+F search, Cmd+G and Cmd+Shift+G next and previous result, Cmd+= and Cmd+- zoom, Cmd+0
fit width, Cmd+\\ sidebar, ← → Space turn pages, F Focus mode (Esc leaves). Viewing one side only and how single-key
shortcuts behave while typing are in [apps/desktop/README.md](../apps/desktop/README.md#shortcuts).

## Current limitations

- The installers are not signed (see [README](../README.md#install) for the first-launch steps);
  `apps/desktop/scripts/install-local.sh` installs only on the machine that built it.
- The key sits in a plain-text configuration file, as with the command line; the Keychain is not used yet.
- A translation written with `--out` to a directory that is not next to the source PDF can be reopened only through the
  library.
- Searching Vietnamese text can be off by a few results compared with counting by hand, because BabelDOC breaks lines
  inside words (a known limitation, see the [README status](../README.md#status)).
- Scrolling very fast through a long document (300 pages) pushes WebKit's memory to about 0.7 GB (measured on
  2026-11-20).
