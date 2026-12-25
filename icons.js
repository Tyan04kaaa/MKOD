// Thin, single-colour strokes at a common 24 × 24 grid.
const lines = {
  keyboard:
    '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M5.5 9h.1m3.1 0h.1m3.1 0h.1m3.1 0h.1m3.2 0h.1m-13 3h.1m3.1 0h.1m3.1 0h.1m3.1 0h.1m3.2 0h.1M8 15.3h8"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  plug: '<path d="m14 7 3-3m0 6 3-3M9.5 7.5l7 7m-6-6-4 4a3 3 0 0 0 0 4l1 1a3 3 0 0 0 4 0l4-4M7 17l-4 4"/>',
  help: '<circle cx="12" cy="12" r="9.25"/><path d="M9.3 9a2.8 2.8 0 1 1 4 2.6c-1 .5-1.3.9-1.3 2M12 17h.01"/>',
  sliders:
    '<path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2.2"/><circle cx="15" cy="17" r="2.2"/>',
  keys: '<rect x="3" y="3" width="7" height="7" rx="1.7"/><rect x="14" y="3" width="7" height="7" rx="1.7"/><rect x="3" y="14" width="7" height="7" rx="1.7"/><path d="M14 17.5h7m-3.5-3 3.5 3-3.5 3"/>',
  sun: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4m11.2 11.2L19 19M5 19l1.4-1.4M17.6 6.4 19 5"/>',
  pulse: '<path d="M2 12h5l3.3-9 4.1 18 3-9H22"/>',
  layers: '<path d="m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5"/>',
  undo: '<path d="M4 10h10a6 6 0 0 1 0 12h-3M9 5l-5 5 5 5" transform="translate(0 -2)"/>',
  save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 3v6h7V3m-8 18v-6h10v6"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 16v-5m0-4h.01"/>',
  select:
    '<path d="M3 7V5a2 2 0 0 1 2-2h2m4 0h2m4 0h2a2 2 0 0 1 2 2v2m0 4v2M3 11v2m0 4v2a2 2 0 0 0 2 2h2m4 0h2m-1-9 9 3-4 2-2 4z"/>',
  trigger: '<path d="m4 9 4-4 4 4m-4-4v14m4-4 4 4 4-4m-4 4V5"/>',
  stroke:
    '<path d="M12 3v11m-5-5 5 5 5-5M4 18v1.5a1.5 1.5 0 0 0 1.5 1.5h13a1.5 1.5 0 0 0 1.5-1.5V18"/>',
  zone: '<path d="M4 4h16M4 20h16M5 9h14M5 15h14M6 4l-2 4m7-4L8 9m8-5-3 5m7-5-3 5M7 15l-3 5m8-5-3 5m8-5-3 5m6-4-2 4"/>',
  refresh: '<path d="M20 10a8 8 0 1 0-1.2 7M20 4v6h-6"/>',
  arrow: '<path d="M12 4v16m-7-9 7-7 7 7"/>',
  left: '<path d="M20 12H4m7-7-7 7 7 7"/>',
  back: '<path d="M20 5H9l-7 7 7 7h11a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1zM11 9l6 6m0-6-6 6"/>',
  enter: '<path d="M20 6v8H4m4-4-4 4 4 4"/>',
  shift: '<path d="M8 20h8v-8h5l-9-9-9 9h5z"/>',
  tab: '<path d="M3 12h14m-5-5 5 5-5 5m9-12v14"/>',
  win: '<path fill="currentColor" stroke="none" d="M2 5 10.5 3.8V11H2zm10-1.45L22 2v9H12zM2 12.5h8.5v7.7L2 19zm10 0h10V22l-10-1.5z"/>',
  eye: '<path d="M2 12c4-9 16-9 20 0-4 9-16 9-20 0z"/><circle cx="12" cy="12" r="3"/>',
  chip: '<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3M9 9h6v6H9z"/>',
  file: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
};
export function icon(name, size = 18, rotate = 0) {
  return `<svg width="${size}" height="${size}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"><g transform="rotate(${rotate} 12 12)">${lines[name]}</g></svg>`;
}

export function switchGraphic() {
  return `<svg class="switch-art" viewBox="0 0 124 116" aria-hidden="true">
  <defs>
   <linearGradient id="front" x2=".3" y2="1"><stop stop-color="#63666e"/><stop offset="1" stop-color="#292c32"/></linearGradient>
   <linearGradient id="side" x2="0" y2="1"><stop stop-color="#42464f"/><stop offset="1" stop-color="#191c20"/></linearGradient>
   <linearGradient id="top" x2="1" y2="1"><stop stop-color="#777a82"/><stop offset="1" stop-color="#42454e"/></linearGradient>
   <linearGradient id="stem" x2="0" y2="1"><stop stop-color="#ffab7b"/><stop offset="1" stop-color="#f25927"/></linearGradient>
  </defs>
  <g stroke-linejoin="round" stroke-width="1.15">
   <g stroke="#767981">
    <path fill="url(#front)" d="m19 62 43 19v23L24 86z"/>
    <path fill="url(#side)" d="M62 81l44-19-5 24-39 18z"/>
    <path fill="#181a1e" d="m15 55 47-23 48 23-48 23z"/>
    <path fill="#44474d" d="m15 55 47 23v7L15 63z"/>
    <path fill="#262932" d="M62 78l48-23v8L62 85z"/>
    <path fill="url(#front)" d="M20 54l8-16 34 16v20z"/>
    <path fill="url(#side)" d="M62 54l35-16 8 16-43 20z"/>
    <path fill="url(#top)" stroke="#91939a" d="M28 38 62 22l35 16-35 16z"/>
    <path fill="#15171b" d="m39 38 23-11 24 11-24 11z"/>
    <path fill="#282b31" d="m29 57 15 7v-8l-13-6zm52 8 14-7-2-8-12 6z"/>
   </g>
   <g id="stemPart">
    <path fill="#df5728" stroke="#ff915f" d="m44 26 18 9v12l-18-9z"/>
    <path fill="#a83915" stroke="#ff814f" d="m62 35 19-9v12l-19 9z"/>
    <path fill="#ff7742" stroke="#ffa97e" d="m44 26 18-9 19 9-19 9z"/>
    <path fill="url(#stem)" stroke="#ffae80" d="m47 15 6-3 9 4 9-4 6 3-9 4 9 4-6 3-9-4-9 4-6-3 9-4z"/>
    <path fill="#ee612e" stroke="#fa7942" d="m47 23 6 3v8l-6-3zm15-1 9 4v8l-9-4zM47 15l9 4-9 4z"/>
    <path fill="#b8441c" stroke="#ed652c" d="m53 26 9-4v8l-9 4zm18 0 6-3v8l-6 3zm-3-7 9-4v8z"/>
   </g>
   <path d="m16 55 46 22 47-22" fill="none" stroke="#ff784a" stroke-width="1.4" opacity=".85"/>
  </g>
 </svg>`;
}
