"""Alerts: sources -> deduplicated alerts in SQLite -> per-severity routing -> transports.

See ``engine.py`` for the pipeline, ``sources.py`` for what raises alerts and
``transports.py`` for delivery (dry-run by default).
"""

from sentinel.alerts.engine import AlertEngine, maybe_check  # noqa: F401
