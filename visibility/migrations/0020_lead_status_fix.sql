-- Cold-call "no"s were filed as Closed Lost (Tristan, 2026-12-18). Closed Lost now means only "had the
-- meeting and didn't sign". Move every Closed Lost lead that never had a held meeting to what really
-- happened, from its most recent logged call. updated_at is left alone so the lists keep their order.

-- numbers on the do-not-call list
UPDATE leads SET status = 'Do Not Call'
WHERE status = 'Closed Lost'
  AND phone_norm IN (SELECT phone_norm FROM dnc)
  AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m.lead_id = leads.id AND m.status = 'held');

-- everything else, by the result of the lead's last call
UPDATE leads SET status = CASE (SELECT c.outcome FROM calls c WHERE c.lead_id = leads.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1)
    WHEN 'not_interested' THEN 'Not Interested'
    WHEN 'wrong_number' THEN 'Wrong Number'
    WHEN 'dnc' THEN 'Do Not Call'
  END
WHERE status = 'Closed Lost'
  AND (SELECT c.outcome FROM calls c WHERE c.lead_id = leads.id ORDER BY c.created_at DESC, c.id DESC LIMIT 1) IN ('not_interested', 'wrong_number', 'dnc')
  AND NOT EXISTS (SELECT 1 FROM meetings m WHERE m.lead_id = leads.id AND m.status = 'held');
