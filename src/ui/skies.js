// Three poster skies. rings[0] is the sun, then bands spreading outward from it.
export const SKIES = {
  dusk: {
    name: 'Dusk', night: 0, bird: '#1d1536',
    rings: ['#ffe9b0', '#ffc878', '#ffab69', '#f68a60', '#e56a63', '#c95070', '#a3417b', '#7b387e', '#573274', '#3b2a63'],
  },
  night: {
    name: 'Night', night: 1, bird: '#dfe7ff',
    rings: ['#fbf6df', '#7f8fce', '#6374bb', '#4e5fa9', '#3d4d95', '#303e80', '#25316b', '#1b2557', '#131b45', '#0d1334'],
  },
  dawn: {
    name: 'Dawn', night: 0, bird: '#17375a',
    rings: ['#fffbea', '#fff0c4', '#ffe0ae', '#ffcfa9', '#fbbfae', '#eeb3ba', '#d8b0cb', '#bcb3da', '#a0bbe2', '#8ac6e2'],
  },
};
