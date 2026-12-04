"""Canary traps: bait files with tracking tokens, watched silently."""

from sentinel.canary.deploy import Canary, CanaryError, deploy
from sentinel.canary.watcher import CanaryWatcher, attribute

__all__ = ["Canary", "CanaryError", "CanaryWatcher", "attribute", "deploy"]
