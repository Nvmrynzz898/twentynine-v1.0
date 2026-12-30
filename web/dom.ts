// Small helpers shared by the page's files.
export const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// Suit shapes, in the order of SUITS.
const PATHS = [
  'M12 1C9 6 2 9 2 15a5 5 0 0 0 8.6 3.4L9 23h6l-1.600-4.600A5 5 0 0 0 22 15C22 9 15 6 12 1Z',
  'M12 22C6 16 1.500 12 1.500 7.500A5.500 5.500 0 0 1 12 5a5.500 5.500 0 0 1 10.500 2.500C22.500 12 18 16 12 22Z',
  'M12 1.500a5 5 0 0 0-4.300 7.500A5 5 0 1 0 10.700 17L9 23h6l-1.700-6a5 5 0 1 0 3-8A5 5 0 0 0 12 1.500Z',
  'M12 1 20.500 12 12 23 3.500 12Z',
];
export const icon = (s: number): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[s]}"/></svg>`;
