// Shared by the wallpaper and the settings window.
window.THEMES = [
  { id: 'neon',   name: 'Neon Frame',     desc: 'Glow border, word network and bubbles',
    cfg: { mode: 'mix',     adaptive: true,  a: '#ff3ea5', b: '#8a3cff', frame: true,  clock: true,  notch: true,  blur: 46, font: 'sans',  bg: 'art' } },
  { id: 'amber',  name: 'Amber Network',  desc: 'Warm constellation of words',
    cfg: { mode: 'net',     adaptive: false, a: '#ffb347', b: '#ff5e1a', frame: true,  clock: true,  notch: true,  blur: 60, font: 'serif', bg: 'art' } },
  { id: 'glass',  name: 'Glass Bubbles',  desc: 'Chat-style lyric bubbles',
    cfg: { mode: 'bubbles', adaptive: true,  a: '#7aa8ff', b: '#b06bff', frame: true,  clock: false, notch: true,  blur: 50, font: 'sans',  bg: 'art' } },
  { id: 'focus',  name: 'Focus',          desc: 'One big line at a time',
    cfg: { mode: 'focus',   adaptive: true,  a: '#ffffff', b: '#9aa4ff', frame: false, clock: false, notch: true,  blur: 70, font: 'sans',  bg: 'art' } },
  { id: 'aurora', name: 'Aurora',         desc: 'Soft color wash, minimal',
    cfg: { mode: 'net',     adaptive: true,  a: '#7dffcb', b: '#6a8bff', frame: false, clock: true,  notch: false, blur: 90, font: 'round', bg: 'art' } },
  { id: 'mono',   name: 'Mono',           desc: 'Black, white, typewriter',
    cfg: { mode: 'focus',   adaptive: false, a: '#f2f2f2', b: '#8a8a8a', frame: false, clock: true,  notch: false, blur: 0,  font: 'mono',  bg: 'dark' } }
];
window.FONTS = {
  sans: 'system-ui,-apple-system,"Segoe UI",Roboto,sans-serif',
  serif: 'Georgia,"Times New Roman",serif',
  mono: 'ui-monospace,Menlo,Consolas,monospace',
  round: '"Avenir Next","Trebuchet MS",system-ui,sans-serif'
};
window.resolveCfg = (theme, custom) => {
  if (theme === 'custom' && custom) return Object.assign({}, THEMES[0].cfg, custom);
  const t = THEMES.find(x => x.id === theme) || THEMES[0];
  return Object.assign({}, t.cfg);
};
