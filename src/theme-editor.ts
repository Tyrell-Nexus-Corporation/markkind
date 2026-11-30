// Trusted controls shared by the extension reader and the plain-text local file tab.
import { applyTheme, contrast, defaults, isColor, isMode, type Mode, type Theme } from './theme';

const fields = ['paper','ink','accent'] as const;
const names = { paper: 'Background', ink: 'Text', accent: 'Links and focus' };
export function themeEditor(host: HTMLElement, root: HTMLElement, present: (theme: Theme) => void) {
  const firstMode = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  let mode: Mode = firstMode, disposed = false;
  const palettes = { light: { ...defaults.light }, dark: { ...defaults.dark } };
  const label = document.createElement('label'); label.textContent = 'Theme ';
  const select = document.createElement('select'); select.id = 'theme';
  select.add(new Option('Light','light')); select.add(new Option('Dark','dark')); label.append(select);
  const details = document.createElement('details');
  const summary = document.createElement('summary'); summary.textContent = 'Colors';
  const panel = document.createElement('div'); panel.className = 'theme-fields';
  const title = document.createElement('strong'); panel.append(title);
  const status = document.createElement('small'); status.setAttribute('role','status');
  const reset = document.createElement('button'); reset.type = 'button'; reset.textContent = 'Reset to defaults';
  const inputs = fields.map(field => {
    const label = document.createElement('label'); label.textContent = names[field];
    const input = document.createElement('input'); input.type = 'color'; input.id = `theme-${field}`;
    input.oninput = () => { if (isColor(input.value)) { palettes[mode][field] = input.value; paint(); } };
    input.onchange = () => { if (isColor(input.value)) { palettes[mode][field] = input.value; paint(); save({ [`${mode}.${field}`]:input.value }); } };
    label.append(input); panel.append(label); return { field,input };
  });
  panel.append(status,reset); details.append(summary,panel); host.classList.add('theme-controls'); host.append(label,details);
  details.onkeydown = event => { if (event.key === 'Escape') { details.open = false; summary.focus(); } };
  function send(): void { if (!disposed) present({ mode, palette: { ...palettes[mode] } }); }
  function paint(): void {
    if (disposed) return;
    const palette = palettes[mode];
    const tokens = applyTheme(root, { mode, palette });
    select.value = mode; title.textContent = `${mode === 'light' ? 'Light' : 'Dark'} colors`;
    for (const { field,input } of inputs) input.value = palette[field];
    const adjusted = tokens.ink !== palette.ink || tokens.accent !== palette.accent;
    status.textContent = `Text ${contrast(tokens.paper,tokens.ink).toFixed(1)}:1 · Links ${contrast(tokens.paper,tokens.accent).toFixed(1)}:1.${adjusted ? ' Colors adjusted for contrast.' : ''}`;
    send();
  }
  function save(values: Record<string,string>): void {
    void chrome.storage.local.set(values).catch(() => { status.textContent = 'Could not save these colors on this device.'; });
  }
  select.onchange = () => { if (isMode(select.value)) { mode = select.value; paint(); save({ mode }); } };
  reset.onclick = () => {
    palettes[mode] = { ...defaults[mode] }; paint();
    save(Object.fromEntries(fields.map(field => [`${mode}.${field}`, defaults[mode][field]])));
  };
  // Separate fixed keys keep a second open tab from overwriting unrelated edits.
  const keys = ['mode', ...(['light','dark'] as const).flatMap(m => fields.map(f => `${m}.${f}`))];
  function load(values: Record<string,unknown>): void {
    if ('mode' in values) mode = isMode(values.mode) ? values.mode : firstMode;
    for (const m of ['light','dark'] as const) for (const f of fields) {
      const key = `${m}.${f}`, value = values[key];
      if (key in values) palettes[m][f] = isColor(value) ? value.toLowerCase() : defaults[m][f];
    }
    paint();
  }
  const changed = (changes: Record<string,chrome.storage.StorageChange>, area: string): void => {
    if (area === 'local' && keys.some(key => key in changes)) load(Object.fromEntries(keys.filter(key => key in changes).map(key => [key,changes[key]?.newValue])));
  };
  paint(); select.disabled = true; host.inert = true;
  chrome.storage.onChanged.addListener(changed);
  void chrome.storage.local.get(keys).then(values => {
    if (disposed) return;
    load(values); if (!isMode(values.mode)) save({ mode });
  }).catch(() => { status.textContent = 'Local settings unavailable.'; }).finally(() => { host.inert = false; select.disabled = false; });
  return { send, dispose() { disposed = true; chrome.storage.onChanged.removeListener(changed); } };
}
