"""Facts about this machine's network setup, read from the OS (kept out of webmon.py, which must
never start a process). Phase 3D: on Windows the website monitor used public resolvers only, but
offices often block port 53 to the internet; it now asks Windows which DNS servers it uses."""

from __future__ import annotations

import ipaddress
import subprocess  # nosec B404 - PowerShell with a fixed argv, read-only

_win_dns: list[str] | None = None


def windows_dns_servers() -> list[str]:
    """The DNS servers Windows itself uses (offices often block port 53 to the internet, so the
    public fallback alone is not enough). Read once from Get-DnsClientServerAddress."""
    global _win_dns
    if _win_dns is not None:
        return list(_win_dns)
    out: list[str] = []
    try:
        r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-Command",
                            "(Get-DnsClientServerAddress -AddressFamily IPv4).ServerAddresses"],
                           capture_output=True, text=True, timeout=20, check=False)  # nosec B603 B607
        for line in r.stdout.splitlines():
            ip = line.strip()
            try:
                addr = ipaddress.ip_address(ip)
            except ValueError:
                continue
            if ip not in out and not addr.is_unspecified:
                out.append(ip)
    except (OSError, subprocess.SubprocessError):
        out = []
    _win_dns = out
    return list(out)
