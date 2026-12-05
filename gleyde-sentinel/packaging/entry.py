"""Entry point of the standalone build (PyInstaller)."""
import multiprocessing
import sys

from sentinel.cli import main

if __name__ == "__main__":
    multiprocessing.freeze_support()  # the scanner's worker pool re-runs this executable
    sys.exit(main())
