"""Verify a Proof Report offline, on any computer: `sentinel proof verify REPORT.json`.

Needs only the Python standard library, `cryptography` and sentinel/proof/model.py: no database, no network, no
keys from the machine that wrote the report. Checks, in order:

1. the file is a Proof Report and its hash matches its contents (no edits);
2. the report signature is valid, and (if you pinned one) made by a key you trust;
3. every daily record links to the one before it (hash chain), from the stated start hash to the stated end hash,
   with no record missing, and each signed record's signature is valid for the key in force at the time;
4. the report was signed by the machine's own key;
5. every number, gap and limit in the summary follows from the signed daily records;
6. optionally, that it continues exactly where last month's report ended.

Any failure gives FAIL with the reason. PASS without a pinned key says so: compare the signer fingerprint with the
one Gleyde gave you separately.
"""

from __future__ import annotations

import base64
import json
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey

from sentinel.proof import model as M


@dataclass
class Result:
    ok: bool = True
    problems: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    signer: str = ""
    pinned: bool = False
    kind: str = ""

    def fail(self, why: str) -> None:
        self.ok = False
        self.problems.append(why)

    @property
    def verdict(self) -> str:
        if not self.ok:
            return "FAIL"
        return "PASS" if self.pinned else "PASS (signer not pinned)"

    def as_dict(self) -> dict[str, Any]:
        return {"verdict": self.verdict, "ok": self.ok, "problems": self.problems, "notes": self.notes,
                "signer": self.signer, "pinned": self.pinned, "kind": self.kind}


def _pub(b64: str) -> Ed25519PublicKey:
    return Ed25519PublicKey.from_public_bytes(base64.b64decode(b64, validate=True))


def _sig_ok(pub_b64: str, sig_b64: str, msg: bytes) -> bool:
    try:
        _pub(pub_b64).verify(base64.b64decode(sig_b64, validate=True), msg)
        return True
    except (InvalidSignature, ValueError, TypeError):
        return False


def _diff(want: Any, got: Any, path: str = "") -> str | None:
    """First difference between the recomputed value and the stated one, in words."""
    if isinstance(want, dict) and isinstance(got, dict):
        for k in sorted(set(want) | set(got)):
            d = _diff(want.get(k), got.get(k), f"{path}.{k}" if path else k)
            if d:
                return d
        return None
    if isinstance(want, list) and isinstance(got, list) and len(want) == len(got):
        for i, (a, b) in enumerate(zip(want, got)):
            d = _diff(a, b, f"{path}[{i}]")
            if d:
                return d
        return None
    if want != got:
        return f"'{path}' says {json.dumps(got)[:80]} but the signed daily records give {json.dumps(want)[:80]}"
    return None


def verify(doc: dict[str, Any], trusted: set[str] | None = None, previous: dict[str, Any] | None = None) -> Result:
    r = Result()
    if not isinstance(doc, dict) or doc.get("format") != M.SCHEMA or not isinstance(doc.get("payload"), dict):
        r.fail("not a Gleyde Sentinel Proof Report (unknown format)")
        return r
    payload = doc["payload"]
    r.kind = str(payload.get("kind", ""))
    # 1. hash
    if M.sha256_hex(M.canon(payload)) != doc.get("report_hash"):
        r.fail("the report was edited after it was signed (its contents do not match its hash)")
    # 2. signature
    sig = doc.get("signature") or {}
    try:
        fp = M.key_fp(base64.b64decode(sig.get("public_key", ""), validate=True))
    except (ValueError, TypeError):
        fp = ""
    r.signer = fp
    if not fp or fp != sig.get("key_fp"):
        r.fail("the signature's key is missing or does not match its stated fingerprint")
    elif not _sig_ok(sig["public_key"], sig.get("sig", ""), str(doc.get("report_hash", "")).encode()):
        r.fail("the signature is not valid for this report (signature changed, or report re-hashed)")
    if trusted is not None:
        if fp in trusted:
            r.pinned = True
        else:
            r.fail(f"signed by key {fp}, which is not one of the keys you said to trust")
    if r.kind == "machine":
        _verify_machine(payload, fp, r)
    elif r.kind == "bundle":
        _verify_bundle(payload, r)
    else:
        r.fail(f"unknown report kind {r.kind!r}")
    if previous is not None:
        if previous.get("payload", {}).get("kind") != "machine" or r.kind != "machine":
            r.notes.append("continuity with a previous report is checked for single-machine reports only")
        else:
            pp = previous["payload"]
            if pp.get("machine", {}).get("id") != payload.get("machine", {}).get("id"):
                r.fail("the previous report is for a different machine")
            elif pp["chain"]["end_hash"] != payload["chain"]["start_hash"]:
                r.fail("this report does not continue from the previous report: records between them are "
                       "missing or were rewritten")
            else:
                r.notes.append(f"continues exactly from the {pp.get('period', {}).get('month')} report")
    if r.ok and not r.pinned:
        r.notes.append(f"signer key {fp}: compare it with the fingerprint Gleyde gave you separately "
                       "(or re-run with --trust KEY)")
    return r


def _verify_machine(p: dict[str, Any], signer: str, r: Result) -> None:
    try:
        keys = p["keys"]
        chain = p["chain"]
        entries = chain["entries"]
        machine_id = p["machine"]["id"]
        period = p["period"]
        declared = p["declared"]
    except (KeyError, TypeError):
        r.fail("the report is missing required sections")
        return
    for fp, pub in keys.items():
        try:
            if M.key_fp(base64.b64decode(pub, validate=True)) != fp:
                r.fail(f"key {fp} in the report does not match its fingerprint")
        except (ValueError, TypeError):
            r.fail(f"key {fp} in the report is not a valid public key")
    # 3. the chain: links, then signatures with the key in force at the time
    for prob in M.check_chain(entries, chain.get("start_hash", ""), machine_id):
        r.fail(prob)
    end = entries[-1]["hash"] if entries else chain.get("start_hash")
    if chain.get("end_hash") != end:
        r.fail("the stated end hash is not the hash of the last record")
    current = None
    unsigned = 0
    for e in entries:
        if not e.get("sig"):
            unsigned += 1
            continue
        k = e.get("key")
        if k not in keys:
            r.fail(f"record {e.get('seq')} is signed by a key the report does not include")
            continue
        if not _sig_ok(keys[k], e["sig"], e.get("hash", "").encode()):
            r.fail(f"record {e.get('seq')}: its signature is not valid")
            continue
        kind = e["body"].get("kind")
        if kind == "key_replaced" and e["body"].get("new_key_fp") == k:
            # the old key was lost: the new key announces itself. Accepted, but the report must say so.
            if current is not None and k != current:
                r.notes.append(f"record {e.get('seq')}: the signing key was replaced without the old key")
        elif current is not None and k != current:
            r.fail(f"record {e.get('seq')} is signed by key {k}, but key {current} was in force")
        current = e["body"].get("new_key_fp") if kind == "key_rotation" else k
    if unsigned:
        r.notes.append(f"{unsigned} daily record(s) are not signed (hash-chained only)")
    # 4. who signed the report
    if current is not None and signer != current:
        r.fail(f"the report is signed by key {signer}, not by this machine's key {current}")
    if current is None:
        r.notes.append("no daily record is signed, so the report key cannot be tied to the machine's records")
    # 5. every figure follows from the records
    if r.ok:
        want = M.summarize(entries, period, declared.get("monitored_days", "every day"))
        d = _diff(want, p.get("summary"))
        if d:
            r.fail("summary does not match the records: " + d)
        else:
            lim = M.limits(want, declared, "machine")
            if lim != p.get("limits"):
                r.fail("the 'Limits of this report' section was changed: it no longer matches the records")
    if p.get("edition") == "internal":
        r.notes.append("internal edition: the details section is covered by the signature but cannot be "
                       "cross-checked against the records")


def _verify_bundle(p: dict[str, Any], r: Result) -> None:
    machines = p.get("machines") or []
    if not machines:
        r.fail("the bundle contains no machine reports")
        return
    seen, month = set(), p.get("period", {}).get("month")
    for i, m in enumerate(machines):
        sub = verify(m)
        mp = m.get("payload", {}) if isinstance(m, dict) else {}
        label = mp.get("machine", {}).get("label") or f"machine {i + 1}"
        for prob in sub.problems:
            r.fail(f"{label}: {prob}")
        mid = mp.get("machine", {}).get("id")
        if mid in seen:
            r.fail(f"{label}: the same machine appears twice")
        seen.add(mid)
        if mp.get("period", {}).get("month") != month:
            r.fail(f"{label}: covers {mp.get('period', {}).get('month')}, not {month}")
        r.notes.append(f"{label}: signed by machine key {sub.signer}")
    if r.ok:
        want = bundle_summary([m["payload"] for m in machines])
        d = _diff(want, p.get("summary"))
        if d:
            r.fail("bundle summary does not match the machine reports: " + d)
        elif p.get("limits") != bundle_limits([m["payload"] for m in machines]):
            r.fail("the bundle's 'Limits of this report' section was changed")


def bundle_summary(payloads: list[dict[str, Any]]) -> dict[str, Any]:
    exp = sum(x["summary"]["days_expected"] for x in payloads)
    mon = sum(x["summary"]["days_monitored"] for x in payloads)
    counts = {k: sum(x["summary"]["counts"][k] for x in payloads) for k in M.COUNT_KEYS}
    attention = [x["machine"]["label"] for x in payloads if x["summary"]["status"] != "Monitored as expected"]
    return {"machines": len(payloads), "days_expected": exp, "days_monitored": mon,
            "coverage_pct": f"{(100 * mon / exp):.1f}" if exp else "0.0", "counts": counts,
            "status": "Needs attention" if attention else "Monitored as expected",
            "reasons": [f"{lab}: needs attention (see its section)" for lab in attention]}


def bundle_limits(payloads: list[dict[str, Any]]) -> list[str]:
    out: list[str] = []
    for x in payloads:
        for line in x["limits"]:
            if line not in out:
                out.append(line)
    return out + ["Each machine's records were checked separately; the combined figures are simple totals."]


def load(path: str | Path) -> dict[str, Any]:
    p = Path(path)
    if p.suffix.lower() == ".pdf":
        p = p.with_suffix(".json")
    return json.loads(p.read_text(encoding="utf-8"))


def pdf_hash(path: str | Path) -> str | None:
    """The full report hash stored in the PDF's metadata (Subject), for checking a PDF against its JSON."""
    import re

    data = Path(path).read_bytes()
    m = re.search(rb"gleyde-proof:sha256:([0-9a-f]{64})", data)
    return m.group(1).decode() if m else None
