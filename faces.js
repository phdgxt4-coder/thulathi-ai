/* ===== وجوه الشخصيات: SVG جوّه الصفحة، من غير أي ملف برّه ===== */
export function faceSVG(id, color, size){
  const c = color || "#888888";
  const s = size || 28;
  const skin = "#f0d0ad";
  const hair = "#3a2b22";
  const shapes = {
    max:
      '<path d="M18.5 33c0-9 6-15 13.5-15S45.5 24 45.5 33c-1.5-4-4-6.5-8-7.2-4.5-.8-9 .4-12.5 2.6-2 1.3-3.5 3-4.5 4.6z" fill="' + hair + '"/>' +
      '<ellipse cx="32" cy="36.5" rx="13.5" ry="15" fill="' + skin + '"/>' +
      '<path d="M18.5 33c0-9 6-15 13.5-15S45.5 24 45.5 33c-1.5-4-4-6.5-8-7.2-4.5-.8-9 .4-12.5 2.6-2 1.3-3.5 3-4.5 4.6z" fill="' + hair + '"/>' +
      '<circle cx="26.8" cy="36.5" r="1.8" fill="#20242c"/><circle cx="37.2" cy="36.5" r="1.8" fill="#20242c"/>' +
      '<path d="M22.6 31.4c2-1 4-1.2 6-.6M35.4 30.8c2-.6 4-.4 6 .6" stroke="' + hair + '" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
      '<path d="M27 44.6c2.6 2.3 7.4 2.3 10 0" stroke="#8a5a3b" stroke-width="1.8" fill="none" stroke-linecap="round"/>',
    leo:
      '<ellipse cx="32" cy="37" rx="13" ry="15" fill="' + skin + '"/>' +
      '<path d="M18.5 33.5 21 21.5l5 6.5 2.6-8.5L33 27.5l4.4-8 2.6 8.5 5-6.5 2.5 12z" fill="#1f2937"/>' +
      '<rect x="21" y="33" width="9.5" height="7.5" rx="3.4" fill="none" stroke="' + c + '" stroke-width="1.7"/>' +
      '<rect x="33.5" y="33" width="9.5" height="7.5" rx="3.4" fill="none" stroke="' + c + '" stroke-width="1.7"/>' +
      '<path d="M30.5 36.6h3" stroke="' + c + '" stroke-width="1.7"/>' +
      '<circle cx="25.8" cy="36.8" r="1.5" fill="#20242c"/><circle cx="38.2" cy="36.8" r="1.5" fill="#20242c"/>' +
      '<path d="M28 45.8h8" stroke="#8a5a3b" stroke-width="1.8" stroke-linecap="round"/>',
    iris:
      '<path d="M17 34c0-10.5 6.6-17 15-17s15 6.5 15 17v14.5c0 4.4-2.2 6.5-4.4 6.5V38.5c-2.4 2.2-6 3.2-10.6 3.2s-8.2-1-10.6-3.2V55c-2.2 0-4.4-2.1-4.4-6.5z" fill="#3b2a3f"/>' +
      '<ellipse cx="32" cy="37.5" rx="12.4" ry="14.4" fill="' + skin + '"/>' +
      '<path d="M19.2 34.5c1-8.4 6.1-13.5 12.8-13.5s11.8 5.1 12.8 13.5c-3.2-4.2-7.4-5.8-12.8-5.8s-9.6 1.6-12.8 5.8z" fill="#3b2a3f"/>' +
      '<circle cx="26.9" cy="37.6" r="1.8" fill="#20242c"/><circle cx="37.1" cy="37.6" r="1.8" fill="#20242c"/>' +
      '<path d="M23.6 34.6c1.4-1 3-1.3 4.6-1M35.8 33.6c1.6-.3 3.2 0 4.6 1" stroke="#3b2a3f" stroke-width="1.4" fill="none" stroke-linecap="round"/>' +
      '<path d="M27.4 45.4c2.4 2 6.8 2 9.2 0" stroke="#a5605f" stroke-width="1.8" fill="none" stroke-linecap="round"/>' +
      '<circle cx="18.6" cy="43" r="1.5" fill="' + c + '"/><circle cx="45.4" cy="43" r="1.5" fill="' + c + '"/>'
  };
  return '<svg class="face" width="' + s + '" height="' + s + '" viewBox="0 0 64 64" aria-hidden="true">' +
    '<circle cx="32" cy="34" r="21" fill="none" stroke="' + c + '" stroke-width="2" opacity=".35"/>' +
    (shapes[id] || shapes.max) + "</svg>";
}
