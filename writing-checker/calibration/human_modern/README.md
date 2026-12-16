# human_modern/: modern human writing (2015 or later)

**This folder is empty on purpose.** Please don't fill it with generated or "pretend human" text. Every
sample here must be real writing by a person.

## What to put here
- Student essays (high school or college): arguments, literary analysis, lab reports, reflections
- Blog posts, newsletters, personal emails, forum posts
- Modern technical writing: documentation, how-tos, reports

## Rules
- **Permission:** only your own writing, writing you have the author's permission to use, or text with an
  explicit public-domain or CC0 license. Don't copy essays from websites.
- **No AI help:** the text must be written without AI tools. Spell-check is fine. If a grammar tool rewrote
  sentences, leave the sample out or put `grammartool` in the file name.
- **Privacy:** remove names, school names, emails and other personal details first.
- **Length:** 200-800 words. Plain UTF-8 text, one sample per `.txt` file.

## File names
`<kind>_<year>_<topic>.txt`, for example:
- `student_2023_history_essay.txt`
- `student_2024_lab_report.txt`
- `blog_2022_cooking.txt`
- `email_2021_work_update.txt`

## Then run
```
node calibrate.js --tune
```
The script picks this folder up automatically, reports it as its own group, and prints a WARNING for any
rule that fires more often here than on the Gutenberg samples in `human/`.
