// The person check on the public forms (src/turnstile.js on the server). Nothing is loaded until someone
// starts filling in a form, and nothing at all while it is switched off.
let site = null; // promise of the site key, or null when off
const siteKey = () => (site ||= fetch('/api/form-check').then((r) => r.json()).then((d) => d.siteKey || null).catch(() => { site = null; return null; }));

let script = null;
const loadScript = () => (script ||= new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  s.async = true;
  s.onload = () => (window.turnstile ? ok(window.turnstile) : no(new Error('no turnstile')));
  s.onerror = () => { script = null; s.remove(); no(new Error('blocked')); };
  document.head.append(s);
}));

const widgets = new WeakMap();
export async function start(form) {
  const key = await siteKey();
  if (!key) return null;
  if (widgets.has(form)) return widgets.get(form);
  const t = await loadScript();
  if (widgets.has(form)) return widgets.get(form);
  const box = document.createElement('div');
  box.className = 'person-check';
  form.querySelector('button[type=submit]').closest('.actions').before(box);
  const w = { t, id: null };
  widgets.set(form, w);
  w.id = t.render(box, { sitekey: key, appearance: 'interaction-only', size: 'flexible', theme: 'auto' });
  return w;
}

// The one-time code to send with the form ('' when the check is off or could not run: the server decides).
export async function personToken(form) {
  try {
    const w = await start(form);
    if (!w) return '';
    for (let i = 0; i < 40; i++) {
      const token = w.t.getResponse(w.id);
      if (token) { setTimeout(() => w.t.reset(w.id), 0); return token; }
      await new Promise((r) => setTimeout(r, 250));
    }
  } catch { /* blocked: the server's answer says what to do */ }
  return '';
}
