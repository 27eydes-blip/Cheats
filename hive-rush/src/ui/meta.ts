/**
 * DAILY and RANKS: DOM sheets over the title in the same style as Settings. Daily shows today's
 * three missions with progress and rewards and the time until they roll over; Ranks shows Hive
 * Rank, the XP bar and the reward at every level (skins highlighted).
 */
import { MAX_RANK, MISSIONS, rankOf, rankReward, type Profile } from '../meta/progress';
import { RARITY_COLOR, skin } from '../skins';
import { ensureTheme } from './theme';

export interface Sheet {
  readonly open: boolean;
  show(): void;
  hide(): void;
}

function sheetShell(id: string, title: string, onClose: () => void): { sheet: HTMLDivElement; body: HTMLDivElement; panel: Sheet; done: HTMLButtonElement } {
  ensureTheme();
  const sheet = document.createElement('div');
  sheet.id = id;
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', title);
  sheet.className = 'hx-sheet';
  sheet.style.cssText = 'touch-action:none;user-select:none';
  const card = document.createElement('div');
  card.className = 'hx-card';
  const h = document.createElement('div');
  h.textContent = title;
  h.className = 'hx-h';
  const body = document.createElement('div');
  body.style.cssText = 'overflow-y:auto;touch-action:pan-y;flex:1;min-height:0';
  const done = document.createElement('button');
  done.textContent = 'DONE';
  done.className = 'hx-btn';
  card.append(h, body, done);
  sheet.append(card);
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'keydown', 'wheel']) sheet.addEventListener(ev, (e) => e.stopPropagation());
  document.body.append(sheet);
  const panel = {
    open: false,
    show(): void {
      panel.open = true;
      sheet.style.display = 'flex';
      done.focus();
    },
    hide(): void {
      panel.open = false;
      sheet.style.display = 'none';
      onClose();
    },
  };
  done.onclick = () => panel.hide();
  sheet.addEventListener('pointerdown', (e) => {
    if (e.target === sheet) panel.hide();
  });
  sheet.addEventListener('keydown', (e) => {
    if ((e as KeyboardEvent).key === 'Escape') panel.hide();
  });
  return { sheet, body, panel, done };
}

const bar = (f: number, col = '#38e1ff'): string =>
  `<div style="height:8px;background:rgba(255,255,255,.08);border:1px solid rgba(56,225,255,.25);border-radius:4px;overflow:hidden;margin-top:4px"><div style="height:100%;width:${Math.round(Math.max(0, Math.min(1, f)) * 100)}%;background:linear-gradient(${col},#b8f6ff)"></div></div>`;

export function mountDaily(profile: () => Profile, onClose: () => void): Sheet {
  const { body, panel } = sheetShell('daily', 'DAILY', onClose);
  const show = panel.show;
  panel.show = () => {
    const p = profile();
    const now = new Date();
    const mid = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const mins = Math.max(0, Math.round((mid.getTime() - now.getTime()) / 60000));
    let html = `<div style="color:#8fb0c8;margin-bottom:8px">NEW MISSIONS IN ${Math.floor(mins / 60)}H ${mins % 60}M</div>`;
    for (const m of p.daily.missions) {
      const d = MISSIONS[m.id]!;
      const prog = d.target >= 10 ? `${Math.floor(m.progress)}/${d.target}` : `${Math.min(d.target, Math.floor(m.progress))}/${d.target}`;
      html += `<div data-mission="${m.id}" style="background:rgba(56,225,255,.05);border:1px solid rgba(56,225,255,.18);border-radius:2px;padding:8px 10px;margin:8px 0;${m.done ? 'box-shadow:inset 0 0 0 2px #3dffa0' : ''}">
        <div style="display:flex;justify-content:space-between"><span>${d.label}</span><span style="color:${m.done ? '#3dffa0' : '#38e1ff'}">${m.done ? 'DONE ✓' : prog}</span></div>
        ${bar(m.progress / d.target, m.done ? '#3dffa0' : '#38e1ff')}
        <div style="color:#ffd866;font-size:12px;margin-top:4px">+${d.pollen} POLLEN · +${d.xp} XP</div></div>`;
    }
    html += `<div style="color:#8fb0c8;font-size:12px;margin-top:6px">Missions pay out the moment you finish the race that completes them.</div>`;
    body.innerHTML = html;
    show();
  };
  return panel;
}

export function mountRanks(profile: () => Profile, onClose: () => void): Sheet {
  const { body, panel } = sheetShell('ranks', 'HIVE RANK', onClose);
  const show = panel.show;
  panel.show = () => {
    const p = profile();
    const r = rankOf(p.xp);
    let html = `<div style="display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:20px;color:#38e1ff">RANK ${r.rank}</span><span style="color:#8fb0c8">${r.rank >= MAX_RANK ? 'MAX' : `${r.into} / ${r.need} XP`}</span></div>${bar(r.into / r.need)}
      <div style="display:flex;justify-content:space-between;color:#8fb0c8;margin:8px 0 6px"><span>POLLEN ${p.pollen}</span><span>RACES ${p.races} · WINS ${p.wins}</span></div>`;
    for (let k = 2; k <= MAX_RANK; k++) {
      const rw = rankReward(k);
      const got = r.rank >= k;
      const sk = rw.skin ? skin(rw.skin) : null;
      const reward = sk ? `<span style="color:${RARITY_COLOR[sk.rarity]}">${sk.name} SKIN</span> + ${rw.pollen}` : `${rw.pollen} POLLEN`;
      html += `<div data-rank="${k}" style="display:flex;justify-content:space-between;padding:5px 8px;border-radius:6px;margin:2px 0;${k === r.rank + 1 ? 'background:rgba(56,225,255,.14);box-shadow:inset 0 0 0 1px #38e1ff' : got ? 'opacity:.55' : 'background:rgba(0,0,0,.18)'}"><span>${got ? '✓ ' : ''}RANK ${k}</span><span>${reward}</span></div>`;
    }
    body.innerHTML = html;
    show();
    const next = body.querySelector(`[data-rank="${Math.min(MAX_RANK, r.rank + 1)}"]`) as HTMLElement | null;
    if (next) body.scrollTop = Math.max(0, next.offsetTop - body.offsetTop - 80);
  };
  return panel;
}
