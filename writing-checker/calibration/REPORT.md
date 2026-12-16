# Calibration report (round 1)

Corpus: 24 human samples (Project Gutenberg, 1776-1918) and 24 AI samples (Claude Haiku, Sonnet and Opus, 8 each).
"Before" is the core at commit a035b68 (step 2, before any tuning). "After" is the current core. Both were run on
the same 48 files with `node calibrate.js`.

## Before / after

| | Before | After |
|---|---|---|
| Human samples in "low" / "moderate" / "high" | 100% / 0% / 0% | 100% / 0% / 0% |
| AI samples in "low" / "moderate" / "high" | 100% / 0% / 0% | 100% / 0% / 0% |
| Human density: median / max (per 100 words) | 0.00 / 1.49 | 0.00 / 0.38 |
| AI density: median / max | 0.00 / 0.63 | 0.00 / 0.63 |
| Human samples with density above 0 | 11 / 24 | 1 / 24 (Montaigne: one real three-adjective stack) |
| Human samples with any highlight | 11 / 24 | 9 / 24 (8 are em-dash highlights only, which add 0 to density) |
| AI samples with any highlight | 2 / 24 | 1 / 24 |
| Vague-paragraph flags, human paragraphs | 38 / 78 (49%) | 16 / 78 (21%) |
| Vague-paragraph flags, AI paragraphs | 88 / 154 (57%) | 48 / 154 (31%) |
| Self-tests | 54 (all pass) | 68 (all pass) |

**Detection of current AI models is about 0%, before and after.** No AI sample reached "moderate". These patterns
come from older chatbot writing, and current models don't produce them. For a revision tool that's acceptable,
because its job is to point out wording a writer may want to change, not to say who wrote something. A detector
with this hit rate would be useless, and one tuned to "catch" these samples would flag human writers. That's why
the UI now presents the tool as revision hints and makes the voice comparison the main feature.

## Every threshold and weight changed

| Setting | Old | New | Why |
|---|---|---|---|
| Density cutoffs (moderate / high) | 3 / 8, hand-set | 3 / 8, in `CONFIG` | Unchanged. The data supports them: the human maximum is now 0.38, so 0% of human samples go above "low" (target: 10% or less "moderate", 5% or less "high"). |
| Band wording | "low / moderate / high" | "within / higher than any / far higher than any of the human samples we tested" | Describes a range instead of claiming anything about authorship. |
| Minimum words for a score | none | 150 | Below 150 words the label reads "not enough text for a reliable read". One phrase in 100 words already gives a density of 1-3. |
| Em-dash contribution to density | weight 1 per dash (with 2 or more dashes) | 0 unless above **3 dashes per 100 words**; weight stays "low"; still highlighted; toggle kept | Biggest human false-positive source (33% of human samples, 0% of AI). Human maximum: 2.11 per 100 words (Huckleberry Finn). |
| Vague paragraph | 35+ words and concrete ratio < 0.03 | 35+ words and **zero** concrete tokens; revision hint only | The old rule flagged 49% of human vs 57% of AI paragraphs. No variant tested separated the groups (see `--tune`). It never affects density. |
| Formal-transition rule | fires on 1 | fires on **2 or more** | A single "moreover" or "hence" fired in Austen, Montaigne and Darwin; 0 AI samples used one. |
| "landscape", "profound" | in the overused-word list | moved to a new `abstract-cliche` rule (medium), abstract sense only ("complex landscape of", "profound impact") | Literal uses fired: "a lovely landscape" (Jerome), "profound depths of the sea" (Darwin). |
| Both-sides rule | included "on the other hand" and bare "both sides" | removed "on the other hand"; "both sides" now needs "of the argument/debate/issue" | Ordinary contrast (Gilman); 0 AI samples used it. |
| Adjective-stack rule | 2 or more adjective-like words out of 3 | also requires all 3 items to be content words of 4+ letters | "idyllic, poetical, and **it**" (Jerome) was matched as a stack. |
| Flat-rhythm, even-paragraph and transition notes | 0.35 / 5 sentences; 0.25 / 5 paragraphs; 3 / 25% | same values, in `CONFIG`; rhythm and paragraph notes need 150+ words | Neither group was flagged by the rhythm note (human lowest CV 0.49, AI 0.41). Sentence-length variation is never a score input. |
| Voice-comparison tolerances | unchanged | unchanged | Out of scope (only the display order changed). |

Side effect: the AI sample `sonnet_06` no longer gets a hint for "The consequences were profound." Only the
attributive form ("a profound impact") is matched now, so the literal "profound depths" isn't.

## Self-tests: 54 to 68

Four existing tests were updated because their rule was intentionally changed:

1. `rule transition: positive`: "Furthermore, we left." became "Furthermore, we left. Moreover, we stayed." (the rule needs 2 or more)
2. `rule both-sides: positive`: "On the other hand, it rained." became "While some argue it helps, it mostly hurts."
3. `density uses weights`: "Furthermore, we delve." (3 words = 100) became "Furthermore, we delve. Moreover, we dig." (8 words = 50)
4. `still flags outside quotes`: "moreover" became "delve" (a single "moreover" no longer fires)

14 tests were added: positive and negative examples for the new `abstract-cliche` rule; 9 corpus negatives (the real
sentences from Jerome, Darwin, Austen, Montaigne and Gilman that used to fire); Montaigne's real adjective stack
stays in the low band; em dashes at a normal human rate add 0; texts under 150 words get "not enough text".

## Still uncertain

- **Every human sample is old, published, edited prose.** How the rules behave on modern student essays, blogs and
  English-learner writing is unknown. Those are the people this tool is for.
- **The four non-native samples come from three famous authors** (Conrad, Tagore, Riis), not English learners.
- **The AI samples come from one company's current models.** Older ChatGPT-style text, which these rules were
  written for, isn't in the corpus.
- **24 + 24 samples is small.** One sample is about 4%, so "5% or less in high" means "at most 1 sample".

## Samples that would help most (in order)

1. **Modern student essays** (`human_modern/`), 20 or more, from different classes. This is the most important,
   and tests false positives on the real audience.
2. **English-learner writing** (`human_esl/`), 20 or more, at different levels. This checks the tool doesn't
   penalize non-native writers.
3. **Modern blogs, emails, documentation** (`human_modern/`).
4. **AI text from other models** (ChatGPT, Gemini, Llama), and **AI text a person then edited**, in `ai/`.
