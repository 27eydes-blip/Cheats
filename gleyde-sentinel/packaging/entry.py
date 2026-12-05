"""Entry point of the standalone build (PyInstaller)."""
import multiprocessing
import os
import subprocess  # nosec B404 - hands the run to the active release's own executable (Windows)
import sys


def _follow_current() -> None:
    """After `sentinel update apply`, the base executable (which the launcher, PATH and services start)
    hands every run to the release ``<install dir>/current`` names. See sentinel.update.dispatch_target."""
    from sentinel.update import dispatch_target

    target = dispatch_target()
    if target is None:
        return
    env = {**os.environ, "GLEYDE_NO_DISPATCH": "1"}
    argv = [str(target)] + sys.argv[1:]
    if os.name == "posix":
        os.execve(str(target), argv, env)  # nosec B606 - a verified release under <root>/releases
    sys.exit(subprocess.call(argv, env=env))  # nosec B603


if __name__ == "__main__":
    multiprocessing.freeze_support()  # the scanner's worker pool re-runs this executable
    _follow_current()
    from sentinel.cli import main

    sys.exit(main())
