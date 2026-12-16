# ai_other/: AI samples from models other than Claude

**This folder is empty on purpose.** The `ai/` folder only has Claude models (Haiku, Sonnet, Opus). The rules
were written for older chatbot writing, so samples from other models are the best test of whether any rule
still matches anything. Please don't fill this folder with text you edited: that goes in `ai_edited/`.

## What to put here
- Unedited output from ChatGPT (any GPT version), Gemini, Llama, Mistral, Copilot or other models
- Everyday tasks a student or worker might ask for: essays, emails, cover letters, blog posts, explanations
- Older model output (for example GPT-3.5 era text) is especially useful

## Rules
- **Unedited:** paste the model's answer exactly as given. Remove only a chat preamble such as
  "Sure! Here's your essay:" if you would never paste that part into a document, and note it in the file name
  with `trimmed`.
- **Your own prompts:** generate the samples yourself. Don't copy AI text from websites, and don't scrape.
- **Don't tell the model about this checker** or ask it to "sound human": that would test the prompt, not the model.
- **Length:** 200-800 words. Plain UTF-8 text, one sample per `.txt` file.

## File names
`<model>_<version-or-year>_<nn>_<topic>.txt` (lowercase, no spaces), for example:
- `chatgpt_gpt4o_01_social_media_essay.txt`
- `gemini_2025_02_cover_letter.txt`
- `llama_3_03_study_tips_trimmed.txt`

## Then run
```
node calibrate.js --tune
```
The script picks this folder up automatically and reports it as its own group (`ai_other`), next to `ai`.
