# ai_edited/: AI text that a person then edited

**This folder is empty on purpose.** In real use, AI text is often reworded before it is handed in. This
group shows how much of each pattern survives editing. Unedited AI text goes in `ai/` or `ai_other/`.

## What to put here
- An AI draft (any model) that a person then revised by hand: reworded sentences, cut filler, added their own
  examples
- Optional but useful: keep the unedited original next to it, so the two can be compared

## Rules
- **Real editing by a person:** don't ask a model, a paraphrasing tool or a "humanizer" to do the editing, and
  don't generate "edited-looking" text. If a grammar tool rewrote sentences, put `grammartool` in the file name.
- **Your own prompts and your own edits** (or the editor's permission). Don't copy text from websites.
- **Privacy:** remove names, school names, emails and other personal details first.
- **Length:** 200-800 words. Plain UTF-8 text, one sample per `.txt` file.

## File names
`<model>_<edit-level>_<nn>_<topic>.txt`, where edit-level is `light` (word swaps, cuts), `medium` (most
sentences touched) or `heavy` (restructured, own examples added). For example:
- `claude_light_01_social_media_essay.txt`
- `chatgpt_heavy_02_cover_letter.txt`

If you keep the unedited original, give it the same name plus `.original` and **don't** end it with `.txt`
(for example `chatgpt_heavy_02_cover_letter.original`), so it isn't counted as an edited sample.

## Then run
```
node calibrate.js --tune
```
The script picks this folder up automatically and reports it as its own group (`ai_edited`).
