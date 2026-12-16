# human_esl/: writing by English learners

**This folder is empty on purpose.** Please don't fill it with generated text or text "written to sound
like" an English learner. Every sample here must be real writing by a person whose first language is not
English.

## Why this matters
AI detectors are known to flag English learners more often than native speakers. This folder is how we
check that the Writing Checker doesn't do the same.

## What to put here
- Essays, short answers, emails or reflections written in English by non-native speakers, at any level
  (beginner to advanced)

## Rules
- **Permission:** only with the writer's permission (for students, follow your school's rules), or text with
  an explicit public-domain or CC0 license.
- **No AI help and no teacher corrections:** use the writing as submitted. Spell-check is fine.
- **Privacy:** remove names, school names and other personal details first.
- **Length:** 200-800 words. Plain UTF-8 text, one sample per `.txt` file.

## File names
`esl_<first-language>_<level>_<topic>.txt`, for example:
- `esl_spanish_intermediate_argument.txt`
- `esl_mandarin_advanced_reflection.txt`
- `esl_arabic_beginner_email.txt`

Use `unknown` if you don't know the language or level.

## Then run
```
node calibrate.js --tune
```
The script reports this folder as its own group and prints a WARNING for any rule that fires more often
here than on the Gutenberg samples in `human/`. Each warning is a false-positive risk to fix.
