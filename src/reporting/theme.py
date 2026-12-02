"""ONYX MERIDIAN visual theme (presentation only; no numbers are computed here).

Palette decisions (validated with the dataviz palette checker on #0A0A0A, all pairs):
* Combined system: champagne gold #C9A96E (client instruction). Gold fails the
  chroma/lightness checks as a data colour, so it always carries secondary
  encoding: thicker line, glow and a direct label.
* Benchmarks: GOOG #338ced (solid), SPY #0aac23 (dashed), QQQ #e24d8b (dotted).
  Normal-vision separation 21.1 (pass); colour-blind separation 7.4 (floor band,
  legal only with secondary encoding: line styles + direct labels, always used).
* Everything else is silver/grey; gold is never used for any other data series.
"""

BG = "#0A0A0A"
PANEL = "#111111"
PANEL_EDGE = "#262626"
GRID = "#1c1c1c"
SILVER = "#C9CDD2"
SILVER_DIM = "#8B9096"
SILVER_FAINT = "#5A5F66"
GOLD = "#C9A96E"
GOLD_BRIGHT = "#E3C892"
BETTER = "#338ced"          # diverging "better" pole (blue)
WORSE = "#eb6263"           # diverging "worse" pole (red)

SERIES = {
    "combined": {"color": GOLD, "dash": "solid", "label": "Combined system"},
    "buy_and_hold_GOOG": {"color": "#338ced", "dash": "solid", "label": "Buy & hold GOOG"},
    "buy_and_hold_SPY": {"color": "#0aac23", "dash": "dash", "label": "Buy & hold SPY"},
    "buy_and_hold_QQQ": {"color": "#e24d8b", "dash": "dot", "label": "Buy & hold QQQ"},
}

TITLE = "ONYX MERIDIAN"
TAGLINE = "Precision Beyond Prediction."
SUBTITLE = "AI Trading Solutions"
DISCLAIMER = ("Research and simulation tool only. Not investment advice. No profitability is implied or "
              "guaranteed. Trading involves risk, including loss of capital. Backtests are research tools, "
              "not proof of future performance.")

MONO = "JetBrains Mono"
SANS = "Inter"


def spaced(text: str) -> str:
    """Widely spaced uppercase label for matplotlib (which has no letter-spacing)."""
    return " ".join(text.upper())
