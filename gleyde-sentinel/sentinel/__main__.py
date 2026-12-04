"""Allow ``python -m sentinel ...`` (used by the background service definitions)."""

import sys

from sentinel.cli import main

sys.exit(main())
