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

To add samples: modern human writing goes in `human_modern/` and English-learner writing in
`human_esl/`. Each folder's README covers permission, privacy, naming and the 200-800 word range.
Never add generated text to a human folder. Then run `node calibrate.js --tune`. Each folder is
reported as its own group, with a WARNING for any rule that fires more there than on `human/`.
