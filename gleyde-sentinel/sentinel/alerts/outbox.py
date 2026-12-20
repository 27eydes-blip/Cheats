"""Persistent alert outbox and its delivery worker (Phase 3A item 2).

A check (canary, heartbeat, scheduler tick) never talks to a mail server or an SMS API:
it decides what to send (routing, rate limits) and queues the message as an
``alert_deliveries`` row with status ``queued`` and the message in ``payload``. A
worker thread in the same process sends queued rows:

* each send runs in its own thread and is given ``send_timeout`` seconds; a transport
  that hangs is abandoned (its thread is a daemon) and the attempt counts as failed;
  while it is still hung, that channel is not tried again;
* failures are retried after 1, 5 and 30 minutes (4 attempts in all), then the row is
  ``failed``: an immediate alert goes back to the daily digest, and the alerts of a
  failed digest are put back for the next one;
* the queue is in SQLite, so messages survive a restart. A row is ``sending`` once claimed and
  ``in_flight`` from just before the transport is called. If the process dies, a ``sending`` row
  (never handed to the transport) is queued again. An ``in_flight`` row may or may not have
  arrived, so it becomes ``unknown`` and is NOT resent (no duplicates). Doctor reports it so
  someone can check the inbox (Phase 3C chaos tests);
* the payload (already redacted) is removed once a row is final.

One worker per process and database. Rows are claimed atomically, so two processes
sharing a database never send the same row twice.
"""

from __future__ import annotations

import base64
import json
import threading
import time
from typing import Any, Callable

from sentinel import chaos
from sentinel.alerts.redact import redact
from sentinel.alerts.transports import Attachment, DeliveryError, Message, Transport, build_transports
from sentinel.config import Config
from sentinel.db import Database, utcnow

BACKOFF = (60.0, 300.0, 1800.0)  # seconds before attempts 2, 3, 4
MAX_ATTEMPTS = len(BACKOFF) + 1
STALE_SENDING = 600.0  # a 'sending' row older than this belonged to a process that died


def encode(msg: Message, alert_ids: list[int] | None = None) -> str:
    return json.dumps({
        "subject": msg.subject, "body": msg.body, "to": list(msg.to),
        "attachments": [{"filename": a.filename, "mime": a.mime, "data": base64.b64encode(a.data).decode("ascii")}
                        for a in msg.attachments],
        "alert_ids": alert_ids or [],
    })


def decode(channel: str, payload: str) -> tuple[Message, list[int]]:
    p = json.loads(payload)
    atts = [Attachment(a["filename"], a["mime"], base64.b64decode(a["data"])) for a in p.get("attachments", [])]
    return Message(channel, p["subject"], p["body"], list(p["to"]), atts), list(p.get("alert_ids", []))


class DeliveryWorker:
    def __init__(self, cfg: Config, db: Database, transports: dict[str, Transport] | None = None,
                 clock: Callable[[], float] = time.time, send_timeout: float | None = None,
                 backoff: tuple[float, ...] = BACKOFF, poll: float = 1.0,
                 log: Callable[[str], None] = lambda m: None) -> None:
        self.cfg, self.db = cfg, db
        self.transports = transports if transports is not None else build_transports(cfg)
        self.clock = clock
        self.send_timeout = send_timeout if send_timeout is not None else float(cfg.alerts.timeout) + 5.0
        self.backoff = backoff
        self.max_attempts = len(backoff) + 1
        self.poll = poll
        self.log = log
        self._stop = threading.Event()
        self._wake = threading.Event()
        self._thread: threading.Thread | None = None
        self._hung: dict[str, threading.Thread] = {}
        self._busy = threading.Lock()

    # ---- lifecycle ------------------------------------------------------------------------
    def start(self) -> "DeliveryWorker":
        if self._thread is None or not self._thread.is_alive():
            self.requeue_stale()
            self._stop.clear()
            self._thread = threading.Thread(target=self._run, name="alert-outbox", daemon=True)
            self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()
        if self._thread is not None:
            self._thread.join(timeout=self.send_timeout + 2)

    @property
    def alive(self) -> bool:
        return self._thread is not None and self._thread.is_alive()

    def wake(self) -> None:
        self._wake.set()

    def _run(self) -> None:
        while not self._stop.is_set():
            try:
                self.process_due()
            except Exception as exc:  # noqa: BLE001 - the worker must survive anything
                self.log(redact(f"outbox: {type(exc).__name__}: {exc}"))
            self._wake.wait(self.poll)
            self._wake.clear()

    # ---- the queue ------------------------------------------------------------------------
    def requeue_stale(self) -> int:
        cutoff = self.clock() - STALE_SENDING
        cur = self.db.execute("UPDATE alert_deliveries SET status='queued' WHERE status='sending' AND"
                              " COALESCE(next_epoch, epoch) < ?", (cutoff,))
        self.db.execute("UPDATE alert_deliveries SET status='unknown', payload=NULL, at=?, error=? WHERE"
                        " status='in_flight' AND COALESCE(next_epoch, epoch) < ?",
                        (utcnow(), "the process stopped while this was being sent: it may or may not have "
                         "arrived, so it was not sent again (no duplicates)", cutoff))
        return cur.rowcount

    def pending(self) -> int:
        return self.db.query_one("SELECT COUNT(*) n FROM alert_deliveries WHERE status IN ('queued', 'sending',"
                                 " 'in_flight')")["n"]

    def process_due(self) -> int:
        """Send every row that is due now. Returns how many were attempted."""
        with self._busy:
            now = self.clock()
            rows = self.db.query("SELECT * FROM alert_deliveries WHERE status='queued' AND COALESCE(next_epoch, 0)<=?"
                                 " ORDER BY id LIMIT 100", (now,))
            n = 0
            for row in rows:
                if self._stop.is_set():
                    break
                claimed = self.db.execute("UPDATE alert_deliveries SET status='sending', next_epoch=? WHERE id=?"
                                          " AND status='queued'", (now, row["id"])).rowcount
                if claimed:
                    self._attempt(row)
                    n += 1
            return n

    def _attempt(self, row: dict[str, Any]) -> None:
        ch = row["channel"]
        transport = self.transports.get(ch)
        error = ""
        status = "failed"
        try:
            msg, alert_ids = decode(ch, row["payload"] or "{}")
        except Exception as exc:  # noqa: BLE001
            msg, alert_ids, error = None, [], f"unreadable queued message: {type(exc).__name__}"
        hung = self._hung.get(ch)
        if msg is None:
            pass
        elif transport is None:
            error = f"no transport for channel {ch}"
        elif hung is not None and hung.is_alive():
            error = f"the previous {ch} send is still hung; not trying another yet"
        else:
            self._hung.pop(ch, None)
            box: dict[str, Any] = {}

            def send() -> None:
                try:
                    box["receipt"] = transport.send(msg)
                    box["ok"] = True
                except DeliveryError as exc:
                    box["error"] = str(exc)
                except Exception as exc:  # noqa: BLE001
                    box["error"] = f"{type(exc).__name__}: {exc}"

            self.db.execute("UPDATE alert_deliveries SET status='in_flight' WHERE id=?", (row["id"],))
            chaos.point("outbox.in_flight")
            t = threading.Thread(target=send, name=f"alert-send-{ch}", daemon=True)
            t.start()
            t.join(self.send_timeout)
            if t.is_alive():
                self._hung[ch] = t
                error = f"{ch} send timed out after {self.send_timeout:g}s (the server did not answer)"
            elif box.get("ok"):
                status = "sent" if getattr(transport, "real", False) else "dry-run"
            else:
                error = box.get("error", "unknown error")
        attempts = int(row["attempts"] or 0) + 1
        error = redact(error)[:500]
        if status != "failed":
            receipt = box.get("receipt")
            response = redact(json.dumps(receipt, sort_keys=True))[:1000] if isinstance(receipt, dict) else None
            self.db.execute("UPDATE alert_deliveries SET status=?, error='', attempts=?, payload=NULL, at=?,"
                            " transport=?, response=? WHERE id=?",
                            (status, attempts, utcnow(), getattr(transport, "name", "-"), response, row["id"]))
            return
        if attempts < self.max_attempts:
            nxt = self.clock() + self.backoff[min(attempts - 1, len(self.backoff) - 1)]
            self.db.execute("UPDATE alert_deliveries SET status='queued', error=?, attempts=?, next_epoch=? WHERE id=?",
                            (f"attempt {attempts} failed, retrying: {error}"[:500], attempts, nxt, row["id"]))
            self.log(f"alert delivery attempt {attempts} failed ({ch}): {error}")
            return
        # Giving up and putting the alert back in the digest are one transaction: two separate commits
        # could leave a delivery 'failed' with its payload gone and the alert in no digest, for good, if
        # the process died (or the second write failed) in between; readers also saw the half-done state.
        ids = alert_ids if row["kind"] == "digest" else ([row["alert_id"]] if row["alert_id"] else [])
        with self.db.transaction() as execute:
            execute("UPDATE alert_deliveries SET status='failed', error=?, attempts=?, payload=NULL, at=? WHERE id=?",
                    (f"gave up after {attempts} attempts: {error}"[:500], attempts, utcnow(), row["id"]))
            if ids and row["kind"] in ("immediate", "digest"):  # nothing is lost: back to the digest
                execute(f"UPDATE alerts SET digest_pending=1 WHERE id IN ({','.join('?' * len(ids))})", tuple(ids))  # nosec B608 - only constant SQL fragments or '?' placeholders are interpolated; values are bound parameters
        self.log(f"alert delivery failed for good ({ch}): {error}")
        if row["kind"] == "report":
            from sentinel.alerts.engine import AlertEngine, AlertInput

            AlertEngine(self.cfg, self.db).raise_alert(AlertInput(
                "report", f"email-failed-{row['id']}", "Monthly report email could not be sent",
                [error, "The report is still in the reports folder. Check: sentinel alerts test"], severity="medium"))

    def flush(self, timeout: float) -> bool:
        """For short-lived commands: send what is due now, wait up to ``timeout`` seconds.
        True if nothing due is left."""
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            self.process_due()
            due = self.db.query_one("SELECT COUNT(*) n FROM alert_deliveries WHERE status='queued' AND"
                                    " COALESCE(next_epoch, 0)<=?", (self.clock(),))["n"]
            if not due:
                return True
            time.sleep(0.05)
        return False


# ---- one worker per process and database ------------------------------------------------------
_workers: dict[str, DeliveryWorker] = {}
_lock = threading.Lock()


def ensure_worker(cfg: Config, db: Database, transports: dict[str, Transport] | None = None,
                  **kw: Any) -> DeliveryWorker:
    key = str(db.path.resolve())
    with _lock:
        w = _workers.get(key)
        if w is None or not w.alive or (transports is not None and w.transports is not transports):
            if w is not None:
                w.stop()
            w = DeliveryWorker(cfg, db, transports, **kw).start()
            _workers[key] = w
        w.wake()
        return w


def stop_all() -> None:
    with _lock:
        for w in _workers.values():
            w.stop()
        _workers.clear()
