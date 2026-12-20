# First real alert send: checklist

Sentinel's email and SMS code has only been tested against local stand-ins (a real STARTTLS mail
server on the test machine and fake SendGrid/Twilio endpoints). No real message has ever been sent.
This checklist is how you prove it on one real install. It takes about 15 minutes.

`sentinel doctor` shows **WARN "no real … test message has ever been sent"** for each real channel
until you finish step 6 for it.

## Before you start

- [ ] An admin terminal on the PC (Administrator PowerShell on Windows, `sudo` on macOS/Linux).
- [ ] Email: an SMTP account that may send from the `email_from` address (port 587 STARTTLS or
      465 SSL), **or** a SendGrid API key with a verified sender.
- [ ] SMS: a Twilio account SID, auth token and a Twilio phone number. Trial accounts can only text
      numbers you have verified in Twilio.
- [ ] A phone and inbox you can check right now.

## Steps

1. **Settings.** In the config file, under `[alerts]`, set:
   - email: `email_transport = "smtp"` (or `"sendgrid"`), `email_from`, `email_to`, and for SMTP
     `smtp_host`, `smtp_port`, `smtp_security`;
   - SMS: `sms_transport = "twilio"`, `sms_from` (the Twilio number), `sms_to` (in +15551234567 form).

2. **Credentials** for this terminal only (never in the config file, never `setx /M`):
   `GLEYDE_SMTP_USER` + `GLEYDE_SMTP_PASSWORD`, or `GLEYDE_SENDGRID_API_KEY`, and
   `GLEYDE_TWILIO_ACCOUNT_SID` + `GLEYDE_TWILIO_AUTH_TOKEN`.

3. **Send the test:**
   ```
   sentinel alerts test-send
   ```
   For each channel it prints **DELIVERED TO PROVIDER** or **FAILED**, the provider's own answer
   (SMTP server reply, SendGrid message id, Twilio message SID and delivery status) and a code
   like `GS-7KQ2MX`. "Delivered to provider" means the provider accepted it, not that it arrived.
   - It refuses to send if `GLEYDE_ALERTS_DRY_RUN` is set or no channel is set to a real service.
   - To test one channel: `--channel email` or `--channel sms`.
   - A second test within 60 seconds needs `--force`.

4. **If it FAILED**, read the provider's response it printed. Common causes: wrong password or API
   key (535 / HTTP 401), the sender address isn't allowed (550 / SendGrid unverified sender), a
   Twilio trial texting an unverified number (error 21608). Fix and repeat step 3.

5. **Check it arrived.** Look in the inbox **and the spam folder**, and on the phone. Each message
   contains the code.

6. **Confirm** with the code from the message you received (not the one on screen, if you can
   avoid it: that proves the message really carried it):
   ```
   sentinel alerts confirm GS-7KQ2MX
   ```
   Codes expire after 14 days.

7. **Hand the credentials to the services** and clear them from the terminal:
   ```
   sentinel alerts install-credentials
   ```
   then remove the variables (`Remove-Item Env:GLEYDE_SMTP_PASSWORD, ...` / `unset ...`).

8. **Check:** `sentinel doctor` should now show **PASS** for "Real email test" (and "Real sms test"),
   reading "… test sent … and confirmed received …".
   The dashboard's Alerts page shows "Proven: received" in the **Real delivery proof** table.

## Afterwards

- If you change the recipients, sender, server or transport, the proof goes **stale** and doctor
  warns again: repeat steps 3 and 6.
- If real alerts later stop getting through (provider down, password changed), the dashboard shows a
  red **ALERTS NOT GETTING THROUGH** banner and doctor shows FAIL once a message has failed
  `retry_warn_attempts` times (default 2), or has been given up on with no later success.
- Every test send and confirmation is written to the tamper-evident audit log, with no secrets.

Please send back: the `sentinel alerts test-send --json` output (it contains no secrets) and the
`sentinel doctor` lines for alerts, so the result can be recorded in `REAL-WORLD-TESTING.md`.
