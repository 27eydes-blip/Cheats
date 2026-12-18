// Pipeline statuses and the caller's one-tap outcomes.

// Cold-call results first, then the meeting stages. "Closed Lost" is only for a prospect who had the
// meeting and didn't sign (Tristan, 2026-12-18): a "no" on a cold call is "Not Interested".
export const STATUSES = ['New', 'Called', 'No Answer', 'Callback', 'Not Interested', 'Wrong Number', 'Do Not Call', 'Meeting Booked', 'Meeting Held', 'Closed Won', 'Closed Lost'];

// only owners move a lead into these (they need a meeting to have happened)
export const OWNER_STATUSES = ['Meeting Held', 'Closed Won', 'Closed Lost'];

// what /team shows for a status whose stored name reads wrong. 'Called' only ever means they spoke with
// someone who didn't say no but wasn't ready, with no callback asked for: "Maybe Later" (Tristan, 2026-12-18)
export const STATUS_LABELS = { Called: 'Maybe Later' };

// outcome id -> what it does to the lead. conversation: the caller spoke with someone.
export const OUTCOMES = {
  no_answer: { label: 'No answer', status: 'No Answer', conversation: false },
  voicemail: { label: 'Left voicemail', status: 'No Answer', conversation: false },
  not_now: { label: 'Maybe later', status: 'Called', conversation: true },
  // the callback time is optional (Tristan, 2026-12-18): with none, the lead comes back after RETRY_MS.Callback
  callback: { label: 'Callback', status: 'Callback', conversation: true, askTime: true },
  booked: { label: 'Meeting booked', status: 'Meeting Booked', conversation: true, viaBooking: true },
  not_interested: { label: 'Not interested', status: 'Not Interested', conversation: true },
  wrong_number: { label: 'Wrong number', status: 'Wrong Number', conversation: false },
  dnc: { label: 'Do not call', status: 'Do Not Call', conversation: true, addsDnc: true },
};

// how long before a lead comes back to the caller queue
export const RETRY_MS = { 'No Answer': 4 * 3600e3, Called: 3 * 86400e3, Callback: 86400e3, New: 0 };

// Tristan's rule: a lead reaches a caller's To call list and Start calling queue only when it shows
// a business name, phone number, website, city, state (for the business's local time) and niche.
// Leads missing any of these still show for the owners under All.
export const completeLead = (a = '') => {
  const c = a ? `${a}.` : '';
  return `(trim(coalesce(${c}business, '')) <> '' AND ${c}phone_norm IS NOT NULL AND trim(coalesce(${c}website, '')) <> ''
    AND trim(coalesce(${c}city, '')) <> '' AND length(trim(coalesce(${c}state, ''))) = 2 AND trim(coalesce(${c}industry, '')) <> '')`;
};
