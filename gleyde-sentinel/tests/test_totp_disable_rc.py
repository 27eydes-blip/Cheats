"""Release-candidate review #15: turning two-factor off for a user also logs that user out everywhere,
like a password or role change does (two-factor is usually removed because a phone was lost)."""

from __future__ import annotations

from sentinel.dashboard import auth


def test_disabling_two_factor_ends_that_users_sessions(db):
    owner = auth.add_user(db, "owner", "a-long-test-password-1", role="admin")  # pragma: allowlist secret
    other = auth.add_user(db, "other", "a-long-test-password-2")  # pragma: allowlist secret
    t_owner, _ = auth.create_session(db, 3600, owner)
    t_other, _ = auth.create_session(db, 3600, other)
    auth.totp_disable(db, "owner")
    assert auth.get_session(db, t_owner) is None
    assert auth.get_session(db, t_other) is not None
