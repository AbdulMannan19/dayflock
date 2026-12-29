// The wallpapers. Every colour in the app is picked from the photo behind it.
// focus and tall say which part of the photo to keep in view on a wide and on a tall screen.
export const SKIES = {
  fjord: { name: 'Fjord', accent: '#a9ecd6', ink: '#06231f', tint: '#0b2023', dim: 0.92, shade: '#5d8794', focus: [0.5, 0.45], tall: [0.36, 0.5] },
  cliff: { name: 'Cliff', accent: '#b5d8ff', ink: '#0a1b2e', tint: '#141f2c', dim: 0.88, shade: '#5c7ea3', focus: [0.5, 0.6], tall: [0.38, 0.5] },
  mist: { name: 'Mist', accent: '#ffc296', ink: '#2c1408', tint: '#2a211f', dim: 0.74, shade: '#8f7f82', focus: [0.5, 0.42], tall: [0.12, 0.5] },
  sunrise: { name: 'Sunrise', accent: '#ffcf70', ink: '#2a1703', tint: '#101a2b', dim: 1, shade: '#7d90b4', focus: [0.5, 0.5], tall: [0.56, 0.5] },
};
/** Falls back to the first wallpaper, for example when old settings name a sky that is gone. */
export const skyName = (name) => (Object.hasOwn(SKIES, name) ? name : 'fjord');
export const nextSky = (name) => { const all = Object.keys(SKIES); return all[(all.indexOf(skyName(name)) + 1) % all.length]; };
export const srcOf = (name) => `../wallpapers/${name}.jpg`;
