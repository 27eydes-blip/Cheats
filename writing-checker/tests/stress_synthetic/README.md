# tests/stress_synthetic/: synthetic stress tests (NOT calibration data)

**These 10 paragraphs were written by an AI (Claude) to imitate human styles**: a casual blog, a formal
student essay, English-learner writing, a README, a cover letter. **No person wrote them.** They are not samples
of human writing and must never be used to calibrate or tune the checker, or quoted as evidence of how it
treats real people.

They exist only as a **regression check**: each one once caused a false alarm (or nearly did), and the
fixes for those must keep working.

| File | What it checks |
|---|---|
| `blog_1_casual.txt` | "day nine", "counter", "butter" count as specific: no vague-paragraph flag |
| `blog_2_casual_dashes.txt` | em dashes at a normal rate add nothing to the score |
| `essay_1_formal_dashes.txt` | formal student essay (Furthermore, Moreover, In conclusion) stays well inside "low" |
| `essay_2_formal_academic.txt` | under 150 words: "not enough text" |
| `esl_1_simple_repeated.txt` | English-learner style with "In conclusion": never above "low" |
| `esl_2_intermediate.txt` | "five minutes", "phone", "classmate" count as specific: no vague-paragraph flag |
| `readme_1_markdown.txt` | documentation-style markdown (headings, bold, code) is not flagged |
| `readme_2_plain.txt` | plain technical README stays "low" |
| `cover_1_standard.txt` | "$15,000" counts as a word (150 words, so a band is shown); openings shown as written ("I am...") |
| `cover_2_enthusiastic.txt` | nothing fires |

## Run
```
node tests/stress_synthetic/run_stress.js            # prints the rules that fire on each; exit 1 if a check fails
node tests/check_calibrate_ignores.js                # proves calibrate.js never reads this folder
```

`calibrate.js` refuses to run on this folder and skips any folder named `tests` or containing `synthetic`,
so these files can't end up in `calibration/results.csv` even if copied into `calibration/` by mistake.
