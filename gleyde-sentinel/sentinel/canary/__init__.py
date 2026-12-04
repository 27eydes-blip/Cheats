"""Canary traps: bait files with tracking tokens, watched silently."""

from sentinel.canary.deploy import Canary, CanaryError, deploy
from sentinel.canary.health import WatcherHealth, watcher_health
from sentinel.canary.watcher import CanaryWatcher, attribute

__all__ = ["Canary", "CanaryError", "CanaryWatcher", "WatcherHealth", "attribute", "deploy", "watcher_health"]
