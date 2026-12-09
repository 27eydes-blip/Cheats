# CBB Dynasty source

The published game is `../cbb/index.html`, built from these files.

- `game.js` - the core game. `f19.js` ... `f25.js` - feature modules, wired in with `patchNN()` calls.
- `css19.css`, `icebase.css` - extra styles. `ice.py` generates the Ice Cold theme rules.
- `pre.html` / `post.html` - the page shell around the script.

Build: `python3 build.py` (run from a copy where `../ghp2/cbb/` points at the published folder).
Tests: `tests/` (Node harnesses; `head.js` loads the built game).
