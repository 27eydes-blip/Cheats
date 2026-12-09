/**
 * The Settings panel: a DOM sheet over the title with the audio mix (music, sound effects, mute),
 * haptics and reduced effects. Every change applies at once and persists (core/settings.ts).
 */
import { saveSettings, type Settings } from '../core/settings';
import { ensureTheme } from './theme';

export interface SettingsPanel {
  readonly open: boolean;
  show(): void;
  hide(): void;
}

export function mountSettings(settings: Settings, apply: (s: Settings) => void, onClose: () => void): SettingsPanel {
  ensureTheme();
  const sheet = document.createElement('div');
  sheet.id = 'settings';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Settings');
  sheet.className = 'hx-sheet';
  sheet.style.cssText = 'touch-action:none;user-select:none';
  const card = document.createElement('div');
  card.className = 'hx-card';
  const h = document.createElement('div');
  h.textContent = 'SETTINGS';
  h.className = 'hx-h';
  card.append(h);

  const commit = (): void => {
    saveSettings(settings);
    apply(settings);
  };
  const slider = (label: string, key: 'music' | 'sfx'): void => {
    const row = document.createElement('label');
    row.style.cssText = 'display:block;margin:10px 0';
    const name = document.createElement('div');
    const val = document.createElement('span');
    val.style.cssText = 'float:right;color:#38e1ff;font-family:ui-monospace,monospace';
    const pct = (): string => `${Math.round(settings[key] * 100)}%`;
    val.textContent = pct();
    name.textContent = label;
    name.append(val);
    const inp = document.createElement('input');
    inp.type = 'range';
    inp.min = '0';
    inp.max = '1';
    inp.step = '0.05';
    inp.value = String(settings[key]);
    inp.setAttribute('aria-label', label);
    inp.style.cssText = 'width:100%;accent-color:#38e1ff;height:28px';
    inp.oninput = () => {
      settings[key] = Number(inp.value);
      val.textContent = pct();
      commit();
    };
    row.append(name, inp);
    card.append(row);
  };
  const toggle = (label: string, key: 'muted' | 'haptics' | 'reducedEffects'): void => {
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin:10px 0;cursor:pointer;min-height:32px';
    const name = document.createElement('span');
    name.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = settings[key];
    inp.setAttribute('aria-label', label);
    inp.style.cssText = 'width:26px;height:26px;accent-color:#38e1ff';
    inp.onchange = () => {
      settings[key] = inp.checked;
      commit();
    };
    row.append(name, inp);
    card.append(row);
  };
  slider('MUSIC', 'music');
  slider('SOUND FX', 'sfx');
  toggle('MUTE ALL', 'muted');
  toggle('HAPTICS', 'haptics');
  toggle('REDUCED EFFECTS', 'reducedEffects');

  const done = document.createElement('button');
  done.textContent = 'DONE';
  done.className = 'hx-btn';
  card.append(done);
  sheet.append(card);
  // nothing on the sheet reaches the game underneath
  for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'touchstart', 'touchmove', 'keydown']) sheet.addEventListener(ev, (e) => e.stopPropagation());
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
  return panel;
}
