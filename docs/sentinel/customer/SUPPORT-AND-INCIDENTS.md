> **DRAFT. Needs attorney review. This is not legal advice.**
> Response times below are proposals for the **free beta** only. Confirm Gleyde can staff them before promising
> them. An attorney should check the incident and notification wording, especially for medical, dental, legal
> and accounting offices, which may have their own breach-notification duties.

# Gleyde Sentinel beta: support and incident process

## How to reach us

- **Support email:** [support@…]. For questions, false alarms and problems with Sentinel.
- **Urgent line:** [phone], [hours, e.g. Mon–Fri 8am–6pm local]. For a suspected attack or ransomware.
- **Security problems in Sentinel itself:** [security contact]. Please don't post them publicly.

Outside those hours, nobody watches alerts for you. **During the beta, Gleyde does not monitor your alerts
around the clock.** The alerts go to the people you chose.

## What to do when you get an alert

| Alert | What it means | What to do |
|---|---|---|
| **Decoy file touched** (canary) | Something opened or changed a decoy file. Could be ransomware, or a person or backup program | **Treat it as urgent.** If files are being renamed or encrypted, **unplug that computer from the network** (cable and Wi-Fi), leave it switched on, and call the urgent line |
| **File quarantined** | Sentinel moved a suspicious file into its encrypted vault | Usually nothing. If it was a file you need, email support; don't restore it yourself unless you're sure |
| **Website down / certificate expiring** | Your site didn't answer, or its certificate is close to expiring | Check whether your own internet is working first (if it's down, the site *looks* down). Then contact your web host |
| **Sentinel service down / not reporting** | Part of Sentinel stopped | Restart the computer. If the alert stays, email support |
| **Configuration changed / audit warning** | Sentinel's settings or records changed unexpectedly | If nobody in your office changed them, call the urgent line |

## Our response targets (beta, best effort)

| Severity | Example | First response | Next step |
|---|---|---|---|
| **1: Urgent** | Possible ransomware, decoy file touched, Sentinel blocking work | [within 1 business hour] during support hours | Call to guide you through isolating the machine; escalate to your IT provider / incident-response firm |
| **2: High** | False alarm quarantining a work file, Sentinel down on a machine | [same business day] | Restore the file or fix the service |
| **3: Normal** | Questions, reports, settings | [2 business days] | |

These are targets, not guarantees. This is a free beta.

## If there is a real incident

1. **Contain:** unplug the affected computer from the network. Don't switch it off and don't delete anything.
2. **Call:** our urgent line and your IT provider. If you have cyber insurance, call its incident hotline. Many
   policies require you to use their approved responders and to notify them quickly.
3. **Preserve:** keep Sentinel's alerts and don't uninstall it. Its audit log and quarantine are evidence.
4. **Notify:** you may have legal duties to tell clients, patients or regulators. **Ask your own lawyer.**
   Gleyde cannot decide that for you.
5. **Review:** after recovery, we go through what Sentinel saw and missed, and write it up for you.

## When Sentinel itself is the problem

If Sentinel quarantines a file it shouldn't have, slows a computer down, or misbehaves:
- **Stop it:** follow "Turning it off" in the [install and uninstall guide](INSTALL-AND-UNINSTALL-GUIDE.md). It
  takes about two minutes and does not touch your files.
- **Tell us**, and we'll restore any quarantined file and fix or roll back the version.
- If we find a problem in Sentinel that affects other beta users, we tell all of them within [2 business days],
  with what to do.
