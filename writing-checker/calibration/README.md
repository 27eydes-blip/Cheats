# Calibration corpus

Used by `../calibrate.js` to tune the Writing Checker's thresholds. It is not loaded by the web page.

## human/ (24 samples, 322-767 words)

Public-domain excerpts from Project Gutenberg (www.gutenberg.org). Each one is a single run of whole
paragraphs, taken from the body of the book (no front matter, headings or license text). Line wrapping
was joined back into paragraphs and `_italic_` markers were removed. The exact book, Gutenberg ID and
genre of every file are listed in `human_sources.json`.

| Group | Files |
|---|---|
| Casual / humor / vernacular | Jerome (Three Men in a Boat), Twain (Huckleberry Finn) |
| Letters, diary, memoir | Twain letters, Gilman (Yellow Wallpaper), Franklin, Douglass |
| Essays (informal to formal) | Lamb, Emerson, Thoreau, Wollstonecraft, Montaigne (translated) |
| Political argument | Paine (Common Sense), The Federalist Papers |
| Technical / scientific / instructional | Darwin, Faraday, Strunk (Elements of Style) |
| Non-native English writers | Riis (Danish-born), Conrad x2 (Polish-born), Tagore (Bengali) |
| Fiction | Austen, Alcott, Twain (Tom Sawyer), Melville |

## ai/ (24 samples, 293-722 words)

Written for this corpus by three Claude models (8 each: `haiku_*`, `sonnet_*`, `opus_*`), each answering
an ordinary chat prompt such as "Write a five-paragraph essay on whether social media does more harm
than good for teenagers." The writers were not told about the checker or its rules. Prompts cover essays,
explanations, blog posts, reviews, documentation, a cover letter and personal essays, including two
"make it casual / sound like a high school student" prompts.

## Known gaps (please add these if you can)

The human side is all published writing from 1776-1918. It has **no**:

1. **Modern student essays** (high school or college, 2015 or later). Most important.
2. **Writing by English learners** (ESL / non-native students). The non-native samples here are famous
   professional authors, which is not the same thing.
3. **Modern casual writing** (blog posts, emails, forum posts).
4. **Modern technical writing** (documentation, lab reports).

The AI side is only Claude models. It has no ChatGPT, Gemini or Llama text, and no AI text that a
person then edited.
Add those in `ai_other/` (other models) and `ai_edited/` (AI text a person edited): see their READMEs.

The synthetic stress paragraphs in `../tests/stress_synthetic/` are AI-written imitations of human styles,
not calibration data. `calibrate.js` never reads them.

Pasted chatbot answers that contain markdown headings are deliberately not flagged for markdown, because README and documentation text uses it, so this tool is not a way to spot pasted chatbot output.

## Add your own samples

**1. Put the files in the right folder.** One sample per plain-text `.txt` file, 200-800 words, real writing only.

| Writing | Folder | Example file name |
|---|---|---|
| Modern human writing (student essays, blogs, emails, docs) | `calibration/human_modern/` | `student_2024_history_essay.txt` |
| English-learner writing | `calibration/human_esl/` | `esl_spanish_intermediate_argument.txt` |
| AI-written text (any model, edited or not) | `calibration/ai/` | `chatgpt_01_social_media.txt` |

Each folder's README covers permission, privacy and naming. **Never put generated text in a `human` folder**,
not even text "written to sound human". It would make the calibration meaningless.

**2. Run the calibration** from the `writing-checker` folder (needs Node 18 or newer; nothing to install):

```
cd writing-checker
node calibrate.js --tune
```

This rewrites `calibration/results.csv` (one row per sample) and prints the analysis. To compare with an older
version of the checker, save that version's HTML somewhere and add `--html path/to/old-index.html`.

**3. Read the output** (top to bottom):

- `Empty groups (...)`: folders with no `.txt` files yet.
- **Summary table**: mean, median and 10th/90th percentile of each measure, one column block per group.
- `=== Density bands per group`: share of each group in "low", "moderate", "high" (or "not enough text").
  **Any human group outside "low" is a false-positive problem.** The target is at most 10% "moderate" and 5% "high".
- `=== Vague paragraphs`: flag rate per group for the current rule and a few alternatives.
- `=== Rules: share of samples where each rule fires`: one row per rule that fired anywhere.
- `WARNING: fires more on human_esl than on Gutenberg human/: transition` means that rule flags more
  English-learner (or modern) samples than old published writing. Each warning is a false-positive risk. Look at
  the examples in the next section, then tighten the rule or lower its weight, and add the sentence to the
  `CORPUS_NEGATIVES` list in `index.html`.
- `=== Human samples with any highlight`: every human sample with a highlight, showing the rule and the exact
  matched text, so you can judge whether it's a real pattern or a false alarm.

**4. Check nothing broke:** open `index.html#test` in a browser. It should say `0 failed`.

