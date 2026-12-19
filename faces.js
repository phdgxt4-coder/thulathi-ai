/* ===== وجوه الشخصيات: أيقونات خطّية جوّه دايرة ملوّنة، SVG جوّه الصفحة ===== */
export function faceSVG(id, color, size, cls){
  const c = color || "#38bdf8";
  const s = size || 40;
  const ring = 21;
  const icons = {
    /* ماكس: وش بيضحك بسماعة */
    max:
      '<path d="M19.5 31a12.5 12.5 0 0 1 25 0" fill="none" stroke="' + c + '" stroke-width="2.2" stroke-linecap="round"/>' +
      '<rect x="16.5" y="29" width="5.4" height="9.6" rx="2.7" fill="' + c + '"/>' +
      '<rect x="42.1" y="29" width="5.4" height="9.6" rx="2.7" fill="' + c + '"/>' +
      '<path d="M44.8 38.6v3.2a3.4 3.4 0 0 1-3.4 3.4h-3.2" fill="none" stroke="' + c + '" stroke-width="1.9" stroke-linecap="round"/>' +
      '<circle cx="26.6" cy="34.6" r="2.05" fill="' + c + '"/>' +
      '<circle cx="37.4" cy="34.6" r="2.05" fill="' + c + '"/>' +
      '<path d="M26.4 41.2c2.6 2.7 8.6 2.7 11.2 0" fill="none" stroke="' + c + '" stroke-width="2.1" stroke-linecap="round"/>',
    /* ليو: </> */
    leo:
      '<path d="M26.6 27.4 19.8 34l6.8 6.6" fill="none" stroke="' + c + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M37.4 27.4 44.2 34l-6.8 6.6" fill="none" stroke="' + c + '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M35.2 24.6 28.8 43.4" fill="none" stroke="' + c + '" stroke-width="2.2" stroke-linecap="round" opacity=".85"/>',
    /* إيريس: طاقية تخرّج */
    iris:
      '<path d="M32 20.6 47 26.4 32 32.2 17 26.4z" fill="' + c + '" opacity=".22"/>' +
      '<path d="M32 20.6 47 26.4 32 32.2 17 26.4z" fill="none" stroke="' + c + '" stroke-width="2.1" stroke-linejoin="round"/>' +
      '<path d="M46.2 27v6.4" fill="none" stroke="' + c + '" stroke-width="1.8" stroke-linecap="round"/>' +
      '<circle cx="46.2" cy="35.2" r="1.9" fill="' + c + '"/>' +
      '<path d="M23.4 30.4v3.2c0 4 3.9 7.2 8.6 7.2s8.6-3.2 8.6-7.2v-3.2" fill="none" stroke="' + c + '" stroke-width="2.1" stroke-linecap="round"/>' +
      '<circle cx="27.9" cy="36.4" r="1.9" fill="' + c + '"/>' +
      '<circle cx="36.1" cy="36.4" r="1.9" fill="' + c + '"/>' +
      '<path d="M29 41.4c1.7 1.5 4.3 1.5 6 0" fill="none" stroke="' + c + '" stroke-width="1.8" stroke-linecap="round"/>'
  };
  return '<svg class="face ' + (cls || "") + '" width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true">' +
    '<circle cx="32" cy="32" r="' + ring + '" fill="' + c + '" opacity=".07"/>' +
    '<circle cx="32" cy="32" r="' + ring + '" fill="none" stroke="' + c + '" stroke-width="1.9" opacity=".85"/>' +
    (icons[id] || icons.max) +
    '</svg>';
}

export const BRAIN_SVG =
  '<svg viewBox="0 0 64 64" width="100%" height="100%" aria-hidden="true">' +
    '<defs><linearGradient id="zg" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#38bdf8"/><stop offset="1" stop-color="#a78bfa"/>' +
    '</linearGradient></defs>' +
    '<path d="M31 15c-3.4-5-11.6-5.4-15 .4-5 1-8 6-5.8 11-3.8 3.4-3.6 9.4.4 12.6-.8 5.6 4 10.2 9.6 9.2 1.8 4 7.4 5.4 11.6 2.4" ' +
      'fill="none" stroke="url(#zg)" stroke-width="2.3" stroke-linecap="round"/>' +
    '<path d="M33 15c3.4-5 11.6-5.4 15 .4 5 1 8 6 5.8 11 3.8 3.4 3.6 9.4-.4 12.6.8 5.6-4 10.2-9.6 9.2-1.8 4-7.4 5.4-11.6 2.4" ' +
      'fill="none" stroke="url(#zg)" stroke-width="2.3" stroke-linecap="round"/>' +
    '<path d="M32 14.4v35.4" fill="none" stroke="url(#zg)" stroke-width="1.6" opacity=".55"/>' +
    '<path d="M32 26.5h-6.5M32 37.5h6.5" stroke="url(#zg)" stroke-width="1.5" opacity=".8"/>' +
    '<circle cx="25.5" cy="26.5" r="2.4" fill="#38bdf8"/>' +
    '<circle cx="38.5" cy="37.5" r="2.4" fill="#a78bfa"/>' +
    '<circle cx="22.6" cy="44.4" r="1.9" fill="#38bdf8" opacity=".9"/>' +
    '<circle cx="41.6" cy="20.2" r="1.9" fill="#a78bfa" opacity=".9"/>' +
  '</svg>';
