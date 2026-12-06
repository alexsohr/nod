export const clayCharacters = [
  'blob',
  'bolt',
  'star',
  'ghost',
  'drop',
  'pebbles',
  'cube',
  'parallelogram',
  'sphere',
  'clover',
  'hexagon',
  'triangle',
  'robot',
  'pet',
  'rover',
  'computer',
  'ufo-2',
  'helmet',
  'bear',
  'dog',
  'frog',
  'penguin-2',
  'duck',
  'mushroom',
  'floppy',
  'owl',
  'elephant',
  'octopus',
  'hedgehog',
  'phone',
  'tv',
  'bulb',
  'monitor',
  'boombox',
  'handheld',
  'top',
  'unicycle',
  'floppy-bot',
  'cloud',
  'clippy',
  'crystal-kite',
  'crystal-scoop-wide',
  'invader',
  'pixel-heart',
  'pixel-skull',
  'pixel-cat',
  'pixel-slime',
  'pixel-rocket',
  'pixel-cactus',
  'pixel-potion',
  'pixel-star',
] as const;

export const clayColors = [
  'pink',
  'tangerine',
  'butter',
  'leaf',
  'mint',
  'sky',
  'iris',
  'ink',
] as const;

export const clayHeadAccessories = [
  'none',
  'cap',
  'beanie',
  'headband',
  'bandana',
  'headphones',
  'pencil',
] as const;

export const clayFaceAccessories = [
  'none',
  'glasses',
  'goggles',
  'shades',
  'cateye',
  'diamond',
] as const;

export const clayBodyAccessories = ['none', 'bowtie'] as const;

export type ClayCharacter = (typeof clayCharacters)[number];
export type ClayColor = (typeof clayColors)[number];
export type ClayHeadAccessory = (typeof clayHeadAccessories)[number];
export type ClayFaceAccessory = (typeof clayFaceAccessories)[number];
export type ClayBodyAccessory = (typeof clayBodyAccessories)[number];

export interface ClayAvatarConfig {
  character: ClayCharacter;
  color: ClayColor;
  head: ClayHeadAccessory;
  face: ClayFaceAccessory;
  body: ClayBodyAccessory;
}

export const defaultNodClayAvatar: ClayAvatarConfig = {
  character: 'blob',
  color: 'pink',
  head: 'cap',
  face: 'none',
  body: 'none',
};

const characterSet = new Set<string>(clayCharacters);
const colorSet = new Set<string>(clayColors);
const headSet = new Set<string>(clayHeadAccessories);
const faceSet = new Set<string>(clayFaceAccessories);
const bodySet = new Set<string>(clayBodyAccessories);

const bareStyles = new Set<string>([
  'robot',
  'pet',
  'phone',
  'tv',
  'computer',
  'helmet',
  'bulb',
  'monitor',
  'boombox',
  'rover',
  'handheld',
  'top',
  'unicycle',
  'floppy-bot',
  'ufo-2',
  'invader',
  'pixel-heart',
  'pixel-skull',
  'pixel-cat',
  'pixel-slime',
  'pixel-rocket',
  'pixel-cactus',
  'pixel-potion',
  'pixel-star',
]);

export function clayCanWear(character: string) {
  return !bareStyles.has(character);
}

export function formatClayAvatar(config: ClayAvatarConfig): string {
  const wearable = clayCanWear(config.character);
  const head = wearable ? config.head : 'none';
  const face = wearable ? config.face : 'none';
  const body = wearable ? config.body : 'none';
  const parts = [`clay:${config.character}:${config.color}`];
  if (head !== 'none') parts.push(`h=${head}`);
  if (face !== 'none') parts.push(`f=${face}`);
  if (body !== 'none') parts.push(`b=${body}`);
  return parts.join(':');
}

export function parseClayAvatar(value: string): ClayAvatarConfig | null {
  if (!value.startsWith('clay:')) return null;
  const parts = value.split(':');
  if (parts.length < 3 || parts.length > 6) return null;
  const [, character, color, ...rest] = parts;
  if (!character || !color || !characterSet.has(character) || !colorSet.has(color)) return null;
  if (!clayCanWear(character) && rest.length > 0) return null;
  let head: ClayHeadAccessory = 'none';
  let face: ClayFaceAccessory = 'none';
  let body: ClayBodyAccessory = 'none';
  const seen = new Set<string>();
  for (const part of rest) {
    const eq = part.indexOf('=');
    if (eq !== 1) return null;
    const slot = part[0]!;
    const item = part.slice(2);
    if (item === 'none' || seen.has(slot)) return null;
    seen.add(slot);
    if (slot === 'h' && headSet.has(item)) head = item as ClayHeadAccessory;
    else if (slot === 'f' && faceSet.has(item)) face = item as ClayFaceAccessory;
    else if (slot === 'b' && bodySet.has(item)) body = item as ClayBodyAccessory;
    else return null;
  }
  return {
    character: character as ClayCharacter,
    color: color as ClayColor,
    head,
    face,
    body,
  };
}

export function isClayAvatar(value: string): boolean {
  return parseClayAvatar(value) !== null;
}

export const defaultBotClayPresets: readonly string[] = [
  formatClayAvatar({
    character: 'bear',
    color: 'mint',
    head: 'none',
    face: 'glasses',
    body: 'none',
  }),
  formatClayAvatar({ character: 'owl', color: 'sky', head: 'none', face: 'none', body: 'bowtie' }),
  formatClayAvatar({
    character: 'robot',
    color: 'tangerine',
    head: 'none',
    face: 'none',
    body: 'none',
  }),
  formatClayAvatar({
    character: 'ghost',
    color: 'iris',
    head: 'beanie',
    face: 'none',
    body: 'none',
  }),
  formatClayAvatar({
    character: 'frog',
    color: 'leaf',
    head: 'headband',
    face: 'none',
    body: 'none',
  }),
  formatClayAvatar({
    character: 'star',
    color: 'butter',
    head: 'none',
    face: 'shades',
    body: 'none',
  }),
  formatClayAvatar({
    character: 'dog',
    color: 'tangerine',
    head: 'bandana',
    face: 'none',
    body: 'none',
  }),
  formatClayAvatar({
    character: 'clover',
    color: 'mint',
    head: 'headphones',
    face: 'none',
    body: 'none',
  }),
  formatClayAvatar({ character: 'duck', color: 'butter', head: 'cap', face: 'none', body: 'none' }),
];

export function pickBotClayAvatar(usedAvatars: readonly string[]): string {
  const used = new Set(usedAvatars);
  const free = defaultBotClayPresets.filter((preset) => !used.has(preset));
  const choices = free.length ? free : defaultBotClayPresets;
  return choices[Math.floor(Math.random() * choices.length)]!;
}
