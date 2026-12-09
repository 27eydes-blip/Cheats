/**
 * The Settings panel: a DOM sheet over the title with the audio mix (music, sound effects, mute),
 * haptics and reduced effects. Every change applies at once and persists (core/settings.ts).
 */
import { saveSettings, type Settings } from '../core/settings';

export interface SettingsPanel {
  readonly open: boolean;
  show(): void;
  hide(): void;
}

export function mountSettings(settings: Settings, apply: (s: Settings) => void, onClose: () => void): SettingsPanel {
  const sheet = document.createElement('div');
  sheet.id = 'settings';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-label', 'Settings');
  sheet.style.cssText =
    'position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:rgba(10,3,0,.6);font:bold 15px/1.3 monospace;color:#fff2d0;touch-action:none;user-select:none';
  const card = document.createElement('div');
  card.style.cssText =
    'background:linear-gradient(#5a2400,#2a0e02);border:3px solid #1a0802;box-shadow:0 0 0 2px #ff9a0a,0 8px 0 #1a0802;border-radius:12px;padding:16px 18px;width:min(86vw,340px)';
  const h = document.createElement('div');
  h.textContent = 'SETTINGS';
  h.style.cssText = 'font-size:22px;color:#ffc23a;text-shadow:2px 2px 0 #1a0802;margin-bottom:12px;letter-spacing:2px';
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
    val.style.cssText = 'float:right;color:#ffe27a';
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
    inp.style.cssText = 'width:100%;accent-color:#ff9a0a;height:28px';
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
    inp.style.cssText = 'width:26px;height:26px;accent-color:#ff9a0a';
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
  done.style.cssText =
    'display:block;width:100%;margin-top:14px;padding:10px;font:bold 18px monospace;color:#fff;background:linear-gradient(#ffc23a 50%,#ff9a0a 50%);border:2px solid #1a0802;border-radius:8px;box-shadow:0 4px 0 #a84400;cursor:pointer;text-shadow:1px 1px 0 #7a3000';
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
