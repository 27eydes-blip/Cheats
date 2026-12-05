# Security policy: Gleyde Sentinel

## Reporting a vulnerability

Please report security problems **privately**. Do not open a public issue.

- Use GitHub's private vulnerability reporting for this repository (**Security → Report a vulnerability**).
- Or email Gleyde Technologies' security contact, which is listed in your service agreement. Put
  "Sentinel security" in the subject line.

Please include:
- the Sentinel version (`sentinel --version`) and the operating system;
- what an attacker needs: local user, network position, a crafted file, and so on;
- the steps to reproduce. A minimal file or request helps most. Use synthetic test data only: never send
  real malware, patient data or client files;
- what you expected to happen and what happened.

What to expect:
- an acknowledgement within 3 business days;
- a first assessment within 10 business days;
- a fix or mitigation plan for confirmed issues, with credit if you want it.

Please give us a reasonable time to fix the problem before you disclose it, normally 90 days. We can agree
a shorter time if the issue is being actively exploited.

## Scope

In scope:
- the `gleyde-sentinel` package;
- its installers (`install.sh`, `install.ps1`);
- the dashboard and fleet server;
- the update and ruleset-sync code.

Out of scope:
- third-party rule content (report that upstream);
- denial of service that needs administrator rights on the machine;
- findings that only apply to modified builds.

## Supported versions

Only the latest release gets security fixes.

## How we check our own code

See `docs/THREAT_MODEL.md` and `docs/SECURITY_FINDINGS.md`. Every CI run includes:
- bandit;
- a secrets scan;
- pip-audit;
- a CycloneDX SBOM;
- property and fuzz tests of the surfaces that read hostile input.
