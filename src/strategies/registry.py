"""Strategy registry: the one place that lists every strategy and variant.

Every registered entry counts as a separate strategy/parameter set tested
(used by the Phase 4 overfitting guard).
"""

from __future__ import annotations

from typing import Any

from src.strategies.base import BaseStrategy
from src.strategies.bollinger import BollingerStrategy
from src.strategies.breakout import BreakoutStrategy
from src.strategies.ma_crossover import MACrossover
from src.strategies.macd import MACDStrategy
from src.strategies.mean_reversion import ZScoreMeanReversion
from src.strategies.momentum import MomentumStrategy
from src.strategies.rsi import RSIStrategy
from src.strategies.trend_following import TrendFollowingStrategy
from src.strategies.volume import VolumeStrategy
from src.strategies.vwap import VWAPStrategy

# name (also the config key under `strategies:`) -> class
REGISTRY: dict[str, type[BaseStrategy]] = {
    "ma_crossover": MACrossover,
    "ma_crossover_fast": MACrossover,
    "rsi": RSIStrategy,
    "macd": MACDStrategy,
    "bollinger": BollingerStrategy,
    "zscore_mean_reversion": ZScoreMeanReversion,
    "momentum": MomentumStrategy,
    "breakout": BreakoutStrategy,
    "volume": VolumeStrategy,
    "trend_following": TrendFollowingStrategy,
    "vwap": VWAPStrategy,
}


def build(name: str, cfg: dict[str, Any]) -> BaseStrategy:
    """Instantiate one registered strategy from config."""
    if name not in REGISTRY:
        raise KeyError(f"unknown strategy '{name}'")
    if name not in cfg.get("strategies", {}):
        raise KeyError(f"strategy '{name}' has no config section under 'strategies'")
    return REGISTRY[name](name=name, params=cfg["strategies"][name],
                          allow_short=cfg["backtest"]["allow_short"],
                          indicator_cfg=cfg["indicators"])


def build_all(cfg: dict[str, Any]) -> list[BaseStrategy]:
    """Instantiate every registered strategy, in registry order."""
    return [build(n, cfg) for n in REGISTRY]


def primary_names(cfg: dict[str, Any]) -> list[str]:
    """The primary strategies: registered entries that are not a ``variant_of`` another."""
    return [n for n in REGISTRY if not cfg["strategies"][n].get("variant_of")]
