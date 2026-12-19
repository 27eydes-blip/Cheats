// Command Center > Owner > Future: the owners' to-do list of what they plan to do later, in order.
// Three lists from the same tasks: Everything, Free and Paid (same order in each). Adding a task needs
// only a name; Free or Paid is a drop-down and every other box is optional (Tristan, Dec 19 2026).
// Owners only; the server checks the role on every /api/cc/future route. Text only, through el().

let H; // helpers from cc.js: { el, put, api, status, openDialog, closeDialog, fmtTime, ask, askFirst, askTick }
let LIST = 'all';
const LISTS = [['all', 'Everything'], ['free', 'Free'], ['paid', 'Paid']];
const KIND_TEXT = { free: 'Free', paid: 'Paid' };
const OPEN_STEPS = new Set(); // tasks whose Steps box is open stay open after a save

export async function viewFuture(view, helpers, msg) {
  H = helpers;
  const { el, put, api, status } = H;
  const d = await api('GET', '/future');
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite', id: 'future-status' });
  if (msg) status(st, msg);
  const reload = (m) => viewFuture(view, helpers, m);
  const fail = (e) => status(document.getElementById('future-status') || st, e.message, false);
  const act = (method, path, body) => async () => { try { const r = await api(method, path, body); await reload(r.message); } catch (e) { fail(e); } };

  const open = d.tasks.filter((t) => !t.doneAt);
  const done = d.tasks.filter((t) => t.doneAt).sort((a, b) => b.doneAt - a.doneAt);
  const count = (k) => (k === 'all' ? open.length : open.filter((t) => t.kind === k).length);
  const shown = LIST === 'all' ? open : open.filter((t) => t.kind === LIST);

  const tabs = el('div', { class: 'chips board-tabs future-tabs', role: 'group', 'aria-label': 'Which list' },
    LISTS.map(([k, label]) => el('button', { class: 'chip', type: 'button', 'data-list': k, 'aria-pressed': String(LIST === k), text: `${label} (${count(k)})`, onclick: () => { LIST = k; reload(); } })));

  const item = (t, i, list) => {
    const filled = d.fields.filter((f) => t[f.key]);
    const quick = ['cost', 'timing', 'who'].filter((k) => t[k]).map((k) => `${d.fields.find((f) => f.key === k).label.replace(/ \(.*\)$/, '')}: ${t[k]}`);
    const move = (dir) => act('POST', `/future/${t.id}/move`, { dir, kind: LIST === 'all' ? null : LIST });
    return el('li', { class: 'future-item', 'data-id': String(t.id) },
      el('span', { class: 'future-num', 'aria-hidden': 'true', text: String(i + 1) }),
      el('div', { class: 'future-body' },
        el('div', { class: 'future-top' },
          el('b', { class: 'future-name', text: t.name }),
          el('span', { class: `pill ${t.kind === 'paid' ? 'maybe' : 'ok'}`, text: KIND_TEXT[t.kind] || t.kind })),
        quick.length ? el('p', { class: 'small muted m-0', text: quick.join(' · ') }) : null,
        stepsBox(t, act),
        filled.length ? el('details', { class: 'future-more' }, el('summary', { text: 'Details' }),
          el('dl', { class: 'future-dl' }, filled.flatMap((f) => [el('dt', { text: f.label }), el('dd', { text: t[f.key] })])),
          el('p', { class: 'small muted m-0', text: `Added${t.createdBy ? ` by ${t.createdBy.split(' ')[0]}` : ''} ${H.fmtTime(t.createdAt)}` })) : null),
      el('div', { class: 'future-actions' },
        el('button', { class: 'btn small ghost', type: 'button', text: '↑', 'aria-label': `Move ${t.name} up`, disabled: i === 0, onclick: move('up') }),
        el('button', { class: 'btn small ghost', type: 'button', text: '↓', 'aria-label': `Move ${t.name} down`, disabled: i === list.length - 1, onclick: move('down') }),
        el('button', { class: 'btn small ghost', type: 'button', text: 'Edit', 'aria-label': `Edit ${t.name}`, onclick: () => taskDialog(d, t, reload) }),
        el('button', { class: 'btn small', type: 'button', text: 'Done', 'aria-label': `Mark ${t.name} done`, onclick: H.askFirst({ title: 'Mark this done?', text: t.name, yes: 'Mark done' }, act('PATCH', `/future/${t.id}`, { done: true })) })));
  };

  const listName = LISTS.find((x) => x[0] === LIST)[1];
  const listBox = el('section', { class: 'home-card wide', id: 'future-list' },
    el('h2', { text: LIST === 'all' ? 'Everything, in order' : `${listName} things to do, in order` }),
    shown.length ? el('ol', { class: 'plain-list future-list' }, shown.map((t, i) => item(t, i, shown)))
      : el('p', { class: 'muted m-0', text: open.length ? `Nothing ${listName.toLowerCase()} on the list yet.` : 'Nothing on the list yet. Press “Add a task” to start it.' }));

  const doneBox = done.length ? el('section', { class: 'home-card wide', id: 'future-done' },
    el('details', {}, el('summary', { text: `Done (${done.length})` }),
      el('ul', { class: 'plain-list future-list mt-1' }, done.map((t) => el('li', { class: 'future-item is-done' },
        el('div', { class: 'future-body' },
          el('div', { class: 'future-top' }, el('b', { class: 'future-name', text: t.name }), el('span', { class: `pill ${t.kind === 'paid' ? 'maybe' : 'ok'}`, text: KIND_TEXT[t.kind] || t.kind })),
          el('p', { class: 'small muted m-0', text: `Done ${H.fmtTime(t.doneAt)}${t.doneBy ? ` by ${t.doneBy.split(' ')[0]}` : ''}${t.steps.length ? ` · ${t.steps.length} step${t.steps.length === 1 ? '' : 's'}` : ''}` })),
        el('div', { class: 'future-actions' },
          el('button', { class: 'btn small ghost', type: 'button', text: 'Not done', 'aria-label': `Put ${t.name} back on the list`, onclick: H.askFirst({ title: 'Put this back on the list?', text: t.name, yes: 'Put it back' }, act('PATCH', `/future/${t.id}`, { done: false })) }),
          el('button', { class: 'btn small ghost', type: 'button', text: 'Edit', 'aria-label': `Edit ${t.name}`, onclick: () => taskDialog(d, t, reload) }))))))) : null;

  put(view,
    el('div', { class: 'home-head', id: 'future-top' },
      el('div', {}, el('h1', { class: 'm-0', text: 'Future' }), el('p', { class: 'muted m-0', text: 'What we plan to do, in order. The top one is next.' })),
      el('button', { class: 'btn', type: 'button', id: 'future-add', text: 'Add a task', onclick: () => taskDialog(d, null, reload) })),
    st, tabs, el('div', { class: 'home-grid' }, listBox, doneBox));
}

// A bigger task's own checklist: tick steps off, move them, remove them, add more.
function stepsBox(t, act) {
  const { el } = H;
  const n = t.steps.length, done = t.steps.filter((x) => x.doneAt).length;
  const input = el('input', { id: `fs-new-${t.id}`, maxlength: '300', placeholder: 'Next step', autocomplete: 'off', 'aria-label': `New step for ${t.name}` });
  const box = el('details', { class: 'future-steps', 'data-task': String(t.id), open: OPEN_STEPS.has(t.id) },
    el('summary', {}, n ? `Steps: ${done} of ${n} done` : 'Steps: none yet'),
    n ? el('progress', { class: 'future-progress', max: String(n), value: String(done), 'aria-label': `${done} of ${n} steps done` }) : null,
    n ? el('ol', { class: 'future-step-list' }, t.steps.map((x, i) => {
      const id = `fs-${x.id}`;
      return el('li', { class: x.doneAt ? 'is-done' : null },
        el('label', { class: 'check future-step', for: id },
          el('input', { type: 'checkbox', id, checked: Boolean(x.doneAt), onchange: H.askTick((on) => ({ title: on ? 'Tick this step off?' : 'Untick this step?', text: x.name, yes: on ? 'Tick it off' : 'Untick it' }), (box) => act('PATCH', `/future/${t.id}/steps/${x.id}`, { done: box.checked })()) }),
          el('span', { text: x.name })),
        el('span', { class: 'future-step-actions' },
          el('button', { class: 'btn small ghost', type: 'button', text: '↑', 'aria-label': `Move step ${x.name} up`, disabled: i === 0, onclick: act('POST', `/future/${t.id}/steps/${x.id}/move`, { dir: 'up' }) }),
          el('button', { class: 'btn small ghost', type: 'button', text: '↓', 'aria-label': `Move step ${x.name} down`, disabled: i === n - 1, onclick: act('POST', `/future/${t.id}/steps/${x.id}/move`, { dir: 'down' }) }),
          el('button', { class: 'btn small ghost', type: 'button', text: '✕', 'aria-label': `Remove step ${x.name}`, onclick: H.askFirst({ title: 'Remove this step?', text: x.name, yes: 'Remove step', danger: true }, act('DELETE', `/future/${t.id}/steps/${x.id}`)) })));
    })) : null,
    el('form', { class: 'future-step-add', onsubmit: (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.focus(); return; }
      OPEN_STEPS.add(t.id);
      act('POST', `/future/${t.id}/steps`, { name: input.value })();
    } }, input, el('button', { class: 'btn small', type: 'submit', text: 'Add step' })));
  box.addEventListener('toggle', () => { if (box.open) OPEN_STEPS.add(t.id); else OPEN_STEPS.delete(t.id); });
  return box;
}

// Add or edit a task in the pop-up. Name is the only required box.
function taskDialog(d, t, reload) {
  const { el, api, status } = H;
  const st = el('p', { class: 'form-status', role: 'status', 'aria-live': 'polite' });
  const name = el('input', { id: 'ft-name', required: true, maxlength: '200', value: t?.name || '', autocomplete: 'off' });
  const kind = el('select', { id: 'ft-kind' }, d.kinds.map((k) => el('option', { value: k, selected: (t?.kind || (LIST === 'paid' ? 'paid' : 'free')) === k, text: KIND_TEXT[k] })));
  const boxes = Object.fromEntries(d.fields.map((f) => [f.key, f.long
    ? el('textarea', { id: `ft-${f.key}`, rows: '3', maxlength: String(f.max), text: t?.[f.key] || '' })
    : el('input', { id: `ft-${f.key}`, maxlength: String(f.max), value: t?.[f.key] || '', autocomplete: 'off' })]));
  const top = t ? null : el('input', { type: 'checkbox', id: 'ft-top' });
  // a new task can start with its steps; after that, steps are added and ticked off on the list
  const stepList = t ? null : el('ol', { class: 'future-new-steps', id: 'ft-steps' });
  const addStepBox = () => {
    const i = stepList.children.length + 1;
    const inp = el('input', { class: 'ft-step', id: `ft-step-${i}`, maxlength: '300', autocomplete: 'off', 'aria-label': `Step ${i}`, placeholder: `Step ${i}`,
      // Enter adds the next step box instead of saving the task
      onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); addStepBox().focus(); } } });
    stepList.append(el('li', {}, inp));
    return inp;
  };
  if (stepList) addStepBox();
  const field = (id, label, input, extra) => el('div', { class: 'field' + (extra ? ' ' + extra : '') }, el('label', { for: id, text: label }), input);
  const form = el('form', { id: 'future-form', class: 'future-form', onsubmit: async (e) => {
    e.preventDefault();
    if (!name.value.trim()) { status(st, 'Give the task a name.', false); name.focus(); return; }
    const body = { name: name.value, kind: kind.value, ...Object.fromEntries(d.fields.map((f) => [f.key, boxes[f.key].value])) };
    if (top) body.top = top.checked;
    if (stepList) body.steps = [...stepList.querySelectorAll('input')].map((x) => x.value).filter((x) => x.trim());
    try {
      const r = await api(t ? 'PATCH' : 'POST', t ? `/future/${t.id}` : '/future', body);
      H.closeDialog();
      await reload(r.message);
    } catch (err) { status(st, err.message, false); }
  } },
    el('p', { class: 'small muted m-0', text: 'Only the name is required. Fill in whatever else you know.' }),
    el('div', { class: 'future-fields' },
      field('ft-name', 'Name (required)', name, 'span'),
      field('ft-kind', 'Free or paid', kind),
      d.fields.map((f) => field(`ft-${f.key}`, f.label, boxes[f.key], f.long ? 'span' : null))),
    stepList ? el('div', { class: 'field mt-1' }, el('label', { for: 'ft-step-1', text: 'Steps (for bigger tasks, optional)' }), stepList,
      el('button', { class: 'btn small ghost', type: 'button', id: 'ft-add-step', text: '+ Add another step', onclick: () => addStepBox().focus() })) : null,
    t ? el('p', { class: 'small muted m-0 mt-1', text: 'Add, tick off or remove steps under “Steps” on the list.' }) : null,
    top ? el('label', { class: 'check', for: 'ft-top' }, top, ' Put it at the top of the list (otherwise it goes at the end)') : null,
    el('div', { class: 'row mt-1' }, el('button', { class: 'btn', type: 'submit', text: t ? 'Save' : 'Add task' })),
    st,
    t ? deleteBox(t, reload) : null);
  H.openDialog(t ? `Edit: ${t.name}` : 'Add a task', form);
  name.focus();
}

// Delete needs a tick first, so one tap can't lose a task.
function deleteBox(t, reload) {
  const { el, api, status } = H;
  const st = el('p', { class: 'form-status', role: 'status' });
  const sure = el('input', { type: 'checkbox', id: 'ft-del-sure' });
  const btn = el('button', { class: 'btn small danger', type: 'button', id: 'ft-delete', disabled: true, text: 'Delete task', onclick: async () => {
    try { const r = await api('DELETE', `/future/${t.id}`); H.closeDialog(); await reload(r.message); } catch (e) { status(st, e.message, false); }
  } });
  sure.addEventListener('change', () => { btn.disabled = !sure.checked; });
  return el('details', { class: 'future-delete mt-2' }, el('summary', { text: 'Delete this task' }),
    el('label', { class: 'check', for: 'ft-del-sure' }, sure, ' Yes, delete it for good (Done keeps it instead)'), btn, st);
}
