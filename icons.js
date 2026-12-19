/* أيقونات خطّية 24×24 — SVG جوّه الصفحة */
const P = {
  file: '<path d="M14 3.5H7A1.5 1.5 0 0 0 5.5 5v14A1.5 1.5 0 0 0 7 20.5h10A1.5 1.5 0 0 0 18.5 19V8z"/><path d="M14 3.5V8h4.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2M12 18.5v2M4.9 7.5l1.7 1M17.4 15.5l1.7 1M4.9 16.5l1.7-1M17.4 8.5l1.7-1"/>',
  brain: '<path d="M12 5.5c-1.3-2-4.6-2.1-5.9.2-2 .4-3.1 2.4-2.3 4.3-1.5 1.3-1.4 3.7.2 4.9-.3 2.2 1.6 4 3.8 3.6.7 1.6 2.9 2.1 4.5.9"/><path d="M12 5.5c1.3-2 4.6-2.1 5.9.2 2 .4 3.1 2.4 2.3 4.3 1.5 1.3 1.4 3.7-.2 4.9.3 2.2-1.6 4-3.8 3.6-.7 1.6-2.9 2.1-4.5.9"/><path d="M12 5v13.5"/>',
  sparkles: '<path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 15.6l-1.7-4.6L6 9.3l4.3-1.7z"/><path d="M18.5 15.5l.8 2.1 2.2.8-2.2.8-.8 2.1-.8-2.1-2.2-.8 2.2-.8z"/>',
  message: '<path d="M20 15.5a2.5 2.5 0 0 1-2.5 2.5H9l-4 3v-3.5A2.5 2.5 0 0 1 4 15V7.5A2.5 2.5 0 0 1 6.5 5h11A2.5 2.5 0 0 1 20 7.5z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h5M13 17h7"/><circle cx="15" cy="7" r="2"/><circle cx="11" cy="17" r="2"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 20c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><path d="M16 5.4a3 3 0 0 1 0 5.6"/><path d="M17.5 14.2c2 .6 3.3 2.3 3.3 4.4"/>',
  shield: '<path d="M12 3.5l7 2.6v5.4c0 4.2-2.9 7.3-7 8.5-4.1-1.2-7-4.3-7-8.5V6.1z"/><path d="M9 12.2l2.1 2.1 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  'arrow-up': '<path d="M12 19V5M6 11l6-6 6 6"/>',
  'chevron-left': '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
  'chevron-down': '<path d="M5.5 9.5 12 16l6.5-6.5"/>',
  check: '<path d="M4.5 12.5 9 17l10.5-10.5"/>',
  trash: '<path d="M4 7h16M9.5 7V4.8h5V7M6.5 7l1 13h9l1-13"/>',
  lightbulb: '<path d="M9 17h6M10 20h4"/><path d="M12 3.5a5.5 5.5 0 0 1 3.2 10c-.5.4-.7.9-.7 1.5H9.5c0-.6-.2-1.1-.7-1.5A5.5 5.5 0 0 1 12 3.5z"/>',
  activity: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.7.4-1.2 1-1.2 1.8v.4"/><path d="M12 17.2v.1"/>',
  logout: '<path d="M15 5.5H6.5A1.5 1.5 0 0 0 5 7v10a1.5 1.5 0 0 0 1.5 1.5H15"/><path d="M13 12h8M18 8.5l3.5 3.5L18 15.5"/>',
  login: '<path d="M9 5.5h8A1.5 1.5 0 0 1 18.5 7v10a1.5 1.5 0 0 1-1.5 1.5H9"/><path d="M13 12H3M6.5 8.5 3 12l3.5 3.5"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  bell: '<path d="M6.5 9.5a5.5 5.5 0 0 1 11 0c0 4 1.5 5.5 1.5 5.5H5s1.5-1.5 1.5-5.5z"/><path d="M10 18a2 2 0 0 0 4 0"/>',
  user: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/>',
  zap: '<path d="M13 3 6 13.5h5L10 21l8-11h-5z"/>',
  wand: '<path d="M4.5 19.5 15 9M13.5 6.5l1.2-2.2 1.2 2.2 2.2 1.2-2.2 1.2-1.2 2.2-1.2-2.2-2.2-1.2z"/><path d="M19 14l.7 1.4 1.4.7-1.4.7-.7 1.4-.7-1.4-1.4-.7 1.4-.7z"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  download: '<path d="M12 4v10M8 10.5l4 4 4-4"/><path d="M5 18.5h14"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M15 6.5V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h1.5"/>',
  code: '<path d="M9 8.5 5 12l4 3.5M15 8.5 19 12l-4 3.5M13.5 6.5l-3 11"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.4 3.6 5.4 3.6 8.5S14.4 18.1 12 20.5C9.6 18.1 8.4 15.1 8.4 12S9.6 5.9 12 3.5z"/>',
  star: '<path d="M12 4l2.4 5 5.6.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.6-.8z"/>',
  book: '<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H18v14H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H18v2.5H6.5"/>'
};

export function iconSVG(name, size){
  const s = size || 18;
  const d = P[name] || P.brain;
  return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
}

export function hydrateIcons(root){
  (root || document).querySelectorAll("[data-icon]").forEach(el => {
    if(el.dataset.done) return;
    el.innerHTML = iconSVG(el.dataset.icon, Number(el.dataset.size || 18));
    el.dataset.done = "1";
  });
}
