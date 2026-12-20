# Gleyde Sentinel: package for an outside security reviewer

This folder is for the independent reviewer we want to hire before Sentinel is sold. It says what the product is,
how it is built, what runs with administrator rights, how keys are handled, and what we already know is weak, so
your time goes into finding what we missed.

**Status, stated plainly.** The only security review so far was done by an AI agent attacking its own team's work
([SECURITY-REVIEW.md](../SECURITY-REVIEW.md)). It is useful as a map of what was already looked at. It is **not**
an independent review and should not be treated as one. Nothing here has been penetration-tested by a human.

## Read in this order

1. [ARCHITECTURE.md](ARCHITECTURE.md): components, processes, data flows, where data lives, what talks to the network.
2. [PRIVILEGES.md](PRIVILEGES.md): what runs as root / SYSTEM / Administrator, and why.
3. [KEYS-AND-VAULT.md](KEYS-AND-VAULT.md): every secret and key, where it lives, who can read it.
4. [THREAT-MODEL.md](THREAT-MODEL.md): the summary, plus pointers into the full model.
5. [KNOWN-LIMITS.md](KNOWN-LIMITS.md): what we already know is weak or unproven. Please don't spend days re-finding these;
   please DO tell us if we have under-rated one.

## What we would most like you to attack

In rough order of how much damage a bug would do:

1. **The vault running as root over user-owned folders** (`gleyde-sentinel/sentinel/quarantine/vault.py`). A Critical
   race (root deletes any file) was found and fixed on Linux/macOS with `dir_fd` pinning; on Windows it is narrowed,
   not closed. Can you still steer a quarantine or restore somewhere else?
2. **The automatic response engine** (`gleyde-sentinel/sentinel/response/`), off by default. At level 3 it kills a
   process; at level 4 it cuts the machine off the network. Can an ordinary user make it kill something important,
   isolate the machine on purpose (a cheap denial of service), or stop it from firing?
3. **Signed updates** (`gleyde-sentinel/sentinel/update.py`, `tools/release_sign.py`). Ed25519 over the manifest,
   expiry, no downgrade, hash-checked extraction. Any way to get an unsigned or older build installed?
4. **The local dashboard** (`gleyde-sentinel/sentinel/dashboard/`): loopback only, argon2id, TOTP, CSRF, CSP.
5. **Alert delivery and secrets** (`gleyde-sentinel/sentinel/alerts/`): can credentials leak into logs, the database,
   reports or alert text? Can someone with local user rights silence alerts without it showing?
6. **The audit log** (`gleyde-sentinel/sentinel/audit.py`): a keyed hash chain plus a head anchor. We know an admin
   can rewrite it; can a non-admin?

## How to build and test it yourself

From a checkout of the repository (Python 3.11+; Linux is easiest; Windows and macOS work):

```
cd gleyde-sentinel
python -m venv .venv && . .venv/bin/activate      # Windows: .venv\Scripts\activate
pip install -e ".[dev]"
python -m pytest -q                                  # ~1,100 tests, a few minutes
bandit -r sentinel -q                                # every kept finding is justified on its line
python tools/release_sign.py rehearse                # the signing flow with a throwaway key
python tools/release_readiness.py                    # what is still missing before a signed release
```

The CI workflow (`.github/workflows/gleyde-sentinel.yml`) builds and tests on Windows, macOS and Linux, installs
the built bundle as a real service on each, and runs the update and tamper tests. Test samples are synthetic or
EICAR only; there is no live malware in the repository.

## Ground rules we would ask of you

- Please don't run it against machines you don't own; the response engine at levels 3-4 really kills processes and
  really changes firewall rules.
- Findings: severity, a reproduction, and whether you exploited it or reasoned it from the code. We will publish
  our response to each in `gleyde-sentinel/docs/SECURITY_FINDINGS.md`.
