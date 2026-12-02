"""Configuration loading and validation.

All tunable values live in ``config/settings.yaml``. This module loads the file,
checks the keys each phase depends on, and resolves project-relative paths.
"""

from __future__ import annotations

import hashlib
from pathlib import Path
from typing import Any

import yaml

PROJECT_ROOT: Path = Path(__file__).resolve().parents[1]
DEFAULT_CONFIG_PATH: Path = PROJECT_ROOT / "config" / "settings.yaml"

DISCLAIMER: str = (
    "Research and simulation tool only. Not investment advice. No profitability "
    "is implied or guaranteed. Trading involves risk, including loss of capital. "
    "Backtests are research tools, not proof of future performance."
)


class ConfigError(ValueError):
    """Raised when the configuration file is missing keys or has invalid values."""


_REQUIRED: dict[str, list[str]] = {
    "data": [
        "source", "primary_ticker", "benchmarks", "risk_free_ticker", "calendar",
        "exchange_timezone", "hash_decimals", "paths", "asset_types", "default_asset_type",
    ],
    "validation": [
        "extreme_move_threshold", "low_volume_ratio", "low_volume_lookback",
        "split_window_sessions", "max_staleness_sessions", "ohlc_tolerance", "adj_factor_tolerance",
        "adj_close_crosscheck_tolerance",
        "known_events",
    ],
}


def load_config(path: str | Path | None = None) -> dict[str, Any]:
    """Load and validate the YAML configuration.

    Args:
        path: Optional path to a settings file. Defaults to ``config/settings.yaml``.

    Returns:
        The parsed configuration dictionary.

    Raises:
        ConfigError: If required sections/keys are missing or values are invalid.
    """
    cfg_path = Path(path) if path else DEFAULT_CONFIG_PATH
    if not cfg_path.exists():
        raise ConfigError(f"Config file not found: {cfg_path}")
    with cfg_path.open("r", encoding="utf-8") as fh:
        cfg = yaml.safe_load(fh)
    if not isinstance(cfg, dict):
        raise ConfigError("Config root must be a mapping.")
    _validate(cfg)
    return cfg


def _validate(cfg: dict[str, Any]) -> None:
    """Check presence and basic sanity of required keys."""
    for section, keys in _REQUIRED.items():
        if section not in cfg or not isinstance(cfg[section], dict):
            raise ConfigError(f"Missing config section: '{section}'")
        missing = [k for k in keys if k not in cfg[section]]
        if missing:
            raise ConfigError(f"Missing keys in '{section}': {missing}")

    v = cfg["validation"]
    if not 0 < float(v["extreme_move_threshold"]) < 1:
        raise ConfigError("validation.extreme_move_threshold must be in (0, 1)")
    if not 0 <= float(v["low_volume_ratio"]) < 1:
        raise ConfigError("validation.low_volume_ratio must be in [0, 1)")
    for k in ("low_volume_lookback", "split_window_sessions", "max_staleness_sessions"):
        if int(v[k]) < 1:
            raise ConfigError(f"validation.{k} must be >= 1")
    if int(cfg["data"]["hash_decimals"]) < 0:
        raise ConfigError("data.hash_decimals must be >= 0")
    for key in ("raw", "processed", "metadata", "reports"):
        if key not in cfg["data"]["paths"]:
            raise ConfigError(f"Missing data.paths.{key}")

    if "splits" in cfg:
        s = cfg["splits"]
        total = float(s["development"]) + float(s["validation"]) + float(s["locked_test"])
        if abs(total - 1.0) > 1e-9:
            raise ConfigError(f"splits must sum to 1.0, got {total}")


def resolve_path(cfg: dict[str, Any], key: str) -> Path:
    """Return the absolute path for ``data.paths.<key>``, creating it if needed."""
    p = Path(cfg["data"]["paths"][key])
    if not p.is_absolute():
        p = PROJECT_ROOT / p
    p.mkdir(parents=True, exist_ok=True)
    return p


def asset_type(cfg: dict[str, Any], ticker: str) -> str:
    """Return the asset type ('equity' or 'rate') configured for a ticker."""
    return cfg["data"]["asset_types"].get(ticker, cfg["data"]["default_asset_type"])


def phase1_tickers(cfg: dict[str, Any]) -> list[str]:
    """Primary ticker, benchmarks and the risk-free series, de-duplicated in order."""
    d = cfg["data"]
    out: list[str] = []
    for t in [d["primary_ticker"], *d["benchmarks"], d["risk_free_ticker"]]:
        if t not in out:
            out.append(t)
    return out


def file_sha256(path: str | Path) -> str:
    """SHA-256 of a file's bytes."""
    h = hashlib.sha256()
    with Path(path).open("rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 16), b""):
            h.update(chunk)
    return h.hexdigest()
