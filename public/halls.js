// Какие залы может включить ведущий. Порядок менять нельзя: по сети ходит номер.
// files — приставка файлов в public/models, surfaces — чем поверхности отличаются от бархатного зала (interior.js),
// tint и low — цвет трёх видов ламп и сколько от них остаётся во время фильма, people — свет для зрителей.
const THEATRE = {
  tint: [[7, 5.18, 3.5], [7, 5.32, 3.64], [1.2, 0.72, 0.336]], low: [0.012, 0.012, 0.29],
  dark: [0.011, 0.0095, 0.011], fill: [0.05, 0.036, 0.031], exits: true,
  people: { sky: '#ffd9b0', ground: '#3a1418', lamp: '#ffb067', low: 0.2, power: 1 },
};
export const HALLS = [
  { ...THEATRE, name: 'Бархатный' },
  {
    ...THEATRE, name: 'Старый театр',
    surfaces: {
      panel: { color: '#c9a45e', map: 'cloth', scale: 1.4, sheen: 0.5 }, wall: { color: '#6d5a34' }, plaster: { color: '#e9dcc0' },
      velvet: { color: '#1f6b50', map: 'cloth', scale: 4, sheen: 1.5 }, curtain: { color: '#17614a', map: 'cloth', scale: 2.4, sheen: 1.3 },
      gold: { color: '#e0ae4e', gloss: 0.55, metal: 1 }, wood: { color: '#a5694f', map: 'wood', scale: 0.7, gloss: 0.4 }, carpet: { color: '#7fc4a4', map: 'carpet', scale: 0.42 },
      night: { color: '#1d2440', stars: 1 },
    },
  },
  {
    name: 'Под звёздами', files: 'open', sky: 1, background: '#05070d',
    tint: [[7, 5.0, 3.1], [2.2, 3.1, 5.2], [1.2, 0.72, 0.336]], low: [0.02, 0.3, 0.3], dark: [0.008, 0.01, 0.016], fill: [0.012, 0.014, 0.022],
    people: { sky: '#a9bde8', ground: '#2a2a20', lamp: '#ffb870', low: 0.3, power: 0.7 },
    surfaces: {
      deck: { color: '#93a08e', map: 'wood', scale: 0.6 }, grass: { color: '#d8e6c0', map: 'grass', scale: 0.35 }, land: { color: '#b9cca4', map: 'grass', scale: 0.2, far: 1 },
      bark: { color: '#4a3527', far: 1 }, leaf: { color: '#3a5a3e', far: 1 }, paint: { color: '#8fa3a0' }, metal: { color: '#aab0b8', gloss: 0.4, metal: 0.7 },
      velvet: { color: '#a8734c', map: 'cloth', scale: 4, sheen: 0.8 }, shell: { color: '#2b2622', gloss: 0.2 }, lamp: { color: '#ffd08a', glow: 0, power: 2 },
    },
  },
  {
    name: 'Космос', files: 'space', sky: 2, background: '#020208',
    tint: [[3.0, 3.4, 4.0], [1.3, 2.3, 3.4], [0.5, 0.9, 1.2]], low: [0.012, 0.014, 0.3], dark: [0.009, 0.01, 0.015], fill: [0.03, 0.036, 0.05],
    people: { sky: '#cfe2ff', ground: '#1b2030', lamp: '#bcd8ff', low: 0.25, power: 0.9 },
    surfaces: {
      hull: { color: '#8d95a3', gloss: 0.35 }, plate: { color: '#6a7280', map: 'plate', scale: 0.65, gloss: 0.55 }, dark: { color: '#1b1f29' }, panel: { color: '#4f5b72', gloss: 0.3 },
      metal: { color: '#9fa9b8', gloss: 0.7, metal: 0.9 }, velvet: { color: '#3d5688', map: 'cloth', scale: 4, sheen: 1 }, shell: { color: '#b9c0ca', gloss: 0.35 }, arm: { color: '#2a2f3a', gloss: 0.5 },
      brass: { color: '#8fb4d8', gloss: 0.7, metal: 1 }, lamp: { color: '#eaf4ff', glow: 0, power: 1.8 }, cove: { color: '#6fc4ff', glow: 1, power: 2 }, step: { color: '#7fe0ff', glow: 2, power: 1.4 },
    },
  },
  {
    name: 'Домашний', files: 'home', sky: 3, background: '#060608',
    tint: [[7, 5.0, 3.2], [5.6, 4.4, 3.4], [2.6, 1.3, 0.5]], low: [0.012, 0.1, 0.22], dark: [0.011, 0.0095, 0.009], fill: [0.05, 0.04, 0.032],
    people: { sky: '#ffe2bd', ground: '#4a3020', lamp: '#ffb870', low: 0.22, power: 0.9 },
    surfaces: {
      floor: { color: '#b9b09a', map: 'wood', scale: 0.5, gloss: 0.3 }, wood: { color: '#a8a48f', map: 'wood', scale: 0.7, gloss: 0.15 }, trim: { color: '#e9e2d6', gloss: 0.15 }, wall: { color: '#8f9c93' },
      plaster: { color: '#e8dfd0' }, carpet: { color: '#b8ab98', map: 'cloth', scale: 1.6, sheen: 0.8 }, velvet: { color: '#8d8478', map: 'cloth', scale: 5, sheen: 0.7 }, pillow: { color: '#a87a5a', map: 'cloth', scale: 6, sheen: 0.7 },
      curtain: { color: '#c9b79a', map: 'cloth', scale: 3, sheen: 0.8 }, brick: { color: '#8f7466' }, stone: { color: '#6f6a66', gloss: 0.2 }, bark: { color: '#3a271b' }, leaf: { color: '#3f7a45', gloss: 0.15, both: 1 }, paint: { color: '#3f6f8c' },
      fire: { color: '#ff8a2a', glow: 5, power: 2.6 }, lamp: { color: '#ffdca6', glow: 0, power: 1.5 }, step: { color: '#ffc46a', glow: 2, power: 1.8 },
      book1: { color: '#80504a' }, book2: { color: '#4a6075' }, book3: { color: '#4f6b45' }, book4: { color: '#d2bf98' },
    },
  },
];
