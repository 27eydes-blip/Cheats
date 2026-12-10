// Pipeline statuses and the caller's one-tap outcomes.

export const STATUSES = ['New', 'Called', 'No Answer', 'Callback', 'Meeting Booked', 'Meeting Held', 'Closed Won', 'Closed Lost'];

// outcome id -> what it does to the lead. conversation: the caller spoke with someone.
export const OUTCOMES = {
  no_answer: { label: 'No answer', status: 'No Answer', conversation: false },
  voicemail: { label: 'Left voicemail', status: 'No Answer', conversation: false },
  not_now: { label: 'Talked, not now', status: 'Called', conversation: true },
  callback: { label: 'Callback', status: 'Callback', conversation: true, needsTime: true },
  booked: { label: 'Meeting booked', status: 'Meeting Booked', conversation: true, viaBooking: true },
  not_interested: { label: 'Not interested', status: 'Closed Lost', conversation: true },
  wrong_number: { label: 'Wrong number', status: 'Closed Lost', conversation: false },
  dnc: { label: 'Do not call', status: 'Closed Lost', conversation: true, addsDnc: true },
};

// how long before a lead comes back to the caller queue
export const RETRY_MS = { 'No Answer': 4 * 3600e3, Called: 3 * 86400e3, New: 0 };
