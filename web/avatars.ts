// Built-in player pictures. A seat stores the index, so keep the order.
const svg = (back: string, shapes: string) =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="${back}" d="M0 0h24v24H0z"/>${shapes}</svg>`;
const eyes = (y: number, gap = 3, r = 1.1) =>
  `<g fill="#17201c"><circle cx="${12 - gap}" cy="${y}" r="${r}"/><circle cx="${12 + gap}" cy="${y}" r="${r}"/></g>`;

export const AVATARS: { name: string; svg: string }[] = [
  { name: 'Tiger', svg: svg('#2f6b4f', `<g fill="#f08a24"><circle cx="6.5" cy="7" r="2.8"/><circle cx="17.5" cy="7" r="2.8"/><circle cx="12" cy="13" r="7.5"/></g><ellipse cx="12" cy="16.3" rx="3.8" ry="2.9" fill="#fffdf5"/><path d="M12 6v3.5M9.3 6.6l.5 2.2M14.7 6.6l-.5 2.2M4.8 13l2.2.4M5.2 16l2-.4M19.2 13l-2.2.4M18.8 16l-2-.4" stroke="#17201c" stroke-width="1.2" stroke-linecap="round"/><path fill="#17201c" d="M10.7 14.6h2.6L12 16.2z"/>${eyes(12)}`) },
  { name: 'Owl', svg: svg('#3d3566', `<path fill="#a8713f" d="M5 4l4 2h6l4-2v10a7 7 0 0 1-14 0z"/><circle cx="8.9" cy="10.5" r="3.3" fill="#fffdf5"/><circle cx="15.1" cy="10.5" r="3.3" fill="#fffdf5"/><path fill="#f0bf4c" d="M10.6 13h2.8L12 16z"/>${eyes(10.5, 3.1, 1.6)}`) },
  { name: 'Elephant', svg: svg('#e9b44c', `<g fill="#7d93a8"><circle cx="5.8" cy="10.5" r="4.3"/><circle cx="18.2" cy="10.5" r="4.3"/></g><path fill="#a3b7c9" d="M6.5 10.5a5.5 5.5 0 0 1 11 0c0 3-1.5 4.5-3.5 5V20a2 2 0 0 1-4 0v-4.500c-2-.5-3.5-2-3.5-5z"/>${eyes(10.5, 2.8, 1)}`) },
  { name: 'Robot', svg: svg('#b5443c', `<path d="M12 7V4" stroke="#dfe6ea" stroke-width="1.5"/><circle cx="12" cy="4" r="1.5" fill="#f0bf4c"/><rect x="5" y="7" width="14" height="12" rx="3" fill="#dfe6ea"/><rect x="7" y="9.5" width="10" height="4" rx="2" fill="#17201c"/><g fill="#6fe0d0"><circle cx="9.5" cy="11.5" r="1.2"/><circle cx="14.5" cy="11.5" r="1.2"/></g><path d="M9 16.300h6" stroke="#17201c" stroke-width="1.3" stroke-linecap="round"/>`) },
  { name: 'Fish', svg: svg('#1f7fa6', `<path fill="#f0bf4c" d="M15 12l6-4.500v9z"/><ellipse cx="10.5" cy="12" rx="7" ry="5" fill="#ff9d5c"/><path d="M11.5 7.300q2.5 4.7 0 9.4" stroke="#fffdf5" stroke-width="1.6" fill="none"/><circle cx="7.3" cy="10.8" r="1.2" fill="#17201c"/>`) },
  { name: 'Fox', svg: svg('#8cc0b4', `<path fill="#d9562b" d="M4 4l5 3.500h6L20 4v8l-8 8-8-8z"/><path fill="#fffdf5" d="M4 12l5.5 1L12 17l2.5-4 5.5-1-8 8z"/><circle cx="12" cy="18.7" r="1.4" fill="#17201c"/>${eyes(11, 3.2, 1)}`) },
  { name: 'Moon', svg: svg('#1c2550', `<path fill="#ffe08a" d="M14.5 4a8.2 8.2 0 1 0 5 12A7 7 0 0 1 14.5 4z"/><g fill="#fffdf5"><circle cx="18" cy="8" r="1.1"/><circle cx="19.5" cy="12" r=".7"/></g><circle cx="8.6" cy="11.5" r="1" fill="#17201c"/><path d="M8.5 15.300q1.5 1.3 3 .3" stroke="#17201c" fill="none" stroke-linecap="round"/>`) },
  { name: 'Tea cup', svg: svg('#d98a94', `<circle cx="17" cy="12.8" r="2.6" fill="none" stroke="#fffdf5" stroke-width="1.6"/><path fill="#fffdf5" d="M5 9.500h12V13a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path fill="#9c5a2b" d="M5 9.500h12V11H5z"/><path d="M9 7.500q-1-1.3 0-2.500M13 7.500q-1-1.3 0-2.500M5 19.800h12" stroke="#fffdf5" stroke-width="1.3" stroke-linecap="round" fill="none"/>`) },
];
