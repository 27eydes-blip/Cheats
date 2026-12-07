# Importing the lead lists (caller dashboard)

Admin only. Two steps: a **preview** that saves nothing, then **Import**. Existing leads are never
changed: any number already in the dashboard (live or archived) or on the do-not-call list is skipped.

## What the import does

| Rule | How |
|---|---|
| No phone number | Row dropped ("No phone number"). An invalid number is dropped too. |
| Duplicates | Dedupe by phone, then by business name + address. The copy in the nearest city is kept. |
| No website | Kept, marked "No website", low priority, ranked below leads with a site. |
| George F Eyde Family LLC | Removed. Any other row with the same phone number is removed too. |
| Other Eyde-named businesses | Kept but held for review: not queued until an admin clears the flag. |
| Very large firms (Deloitte, KPMG, national banks and brokerages, MSU Health Care, ...) | Kept, flagged "Likely not a fit", never queued. An admin can clear the flag. |
| List, niche, city tab + miles, "What I saw on the site" | Kept on every lead and shown to the caller. |
| Business lines / do not call | Every lead is a business line. "Do not call" on any lead adds the number to the permanent team list; callers never see that lead again (queue, lists, search, follow-ups). |
| Split | Each city (all three lists together) goes to one caller. The split walks from the nearest city out and balances the counts. A city that already has an owner keeps it. Admin, "Cities and callers" moves a whole city; `POST /api/caller/admin/leads/:id/assign` moves one lead. |

The rules live in `lib/caller/import.js` (`planImport`, a pure function tested in `tests/caller-import.test.js`).

## Running it in production

1. **Check the earlier migration is applied** (the "Something went wrong" fix):
   `npx wrangler d1 migrations list gleyde-caller --remote`
2. **Back up first** (keep the file on your computer; never commit it):
   `npx wrangler d1 export gleyde-caller --remote --output caller-backup-before-import.sql`
3. **Apply migration 0004 before deploying this code.** The new code reads the new columns, so
   deploying it first would break the dashboard the same way the missing 0003 did:
   `npx wrangler d1 migrations apply gleyde-caller --remote`
   It should list `0004_lead_import.sql` (plus `0003_call_flow.sql` if that wasn't applied yet).
4. **Deploy** the `claude/lead-import` branch the usual way.
5. Make sure Pierce and Mateo are on the caller list (Admin, Callers) and in the Access policy.
6. **Get the CSV**, either way:
   - the combined file `gleyde-leads-all.csv` (1,394 rows, List and City columns), or
   - from each Google Sheet, for every tab: File, Download, Comma-separated values (.csv).
     That saves only the open tab, so it is 20 files per sheet, 60 in all. Keep Google's file names
     (`<sheet title> - <tab>.csv`): the importer reads the list and city from them. You can select
     all 60 at once in the file picker.
7. Admin, **Import leads**: choose the file(s), tick **Pierce** and **Mateo**, press **Preview**.
   On an empty dashboard the preview should read: 1394 rows, 1292 to call, 16 likely not a fit,
   2 held for review, 550 without a website, 84 dropped (66 no phone, 16 duplicate phone, 1 family
   company, 1 sharing its number). If leads are already in production, some rows will show as
   "Already in the dashboard" instead: that is expected, and they are left as is.
8. Press **Import 1310 leads** (the number shown), confirm. It is recorded in the audit log.
9. Check **Cities and callers**. Move any city if you want a different split.

Rolling back an import: every imported lead has `import_id` set (shown in the audit log entry), so
`DELETE FROM leads WHERE import_id = '<id>' AND fresh = 1` removes the ones not yet called.
Run that only after taking a backup.
