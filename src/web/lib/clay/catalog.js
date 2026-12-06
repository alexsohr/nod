// Everything a person can pick, with its display name, in picker order.
// The renderer looks pieces up by id, so this file is the single list of what exists.

export const CHARACTERS = {
  // Placed by hand at the front of the picker
  blob: 'Blob',
  bolt: 'Lightning bolt',
  star: 'Star',
  ghost: 'Ghost',
  drop: 'Raindrop',
  pebbles: 'Pebble stack',
  cube: 'Cube',
  parallelogram: 'Parallelogram',
  sphere: 'Sphere',
  clover: 'Clover',
  hexagon: 'Hexagon',
  triangle: 'Triangle',
  robot: 'Robot',
  pet: 'Pocket pet',
  rover: 'Rover',
  computer: 'Retro computer',
  'ufo-2': 'UFO',
  helmet: 'Astronaut helmet',
  // Creatures
  bear: 'Bear',
  dog: 'Dog',
  frog: 'Frog',
  'penguin-2': 'Penguin',
  duck: 'Rubber duck',
  mushroom: 'Mushroom',
  // Objects
  floppy: 'Floppy disk',
  owl: 'Owl',
  elephant: 'Elephant',
  octopus: 'Octopus',
  hedgehog: 'Hedgehog',
  phone: 'Brick phone',
  tv: 'Television',
  bulb: 'Light bulb',
  monitor: 'Monitor',
  boombox: 'Boombox',
  handheld: 'Handheld console',
  top: 'Spinning top',
  unicycle: 'Unicycle bot',
  'floppy-bot': 'Floppy disk',
  cloud: 'Cloud',
  clippy: 'Clippy',
  // Two cuts of crystal
  'crystal-kite': 'Crystal: Kite',
  'crystal-scoop-wide': 'Crystal: Scoop',
  // Voxel
  invader: 'Invader',
  'pixel-heart': 'Heart',
  'pixel-skull': 'Skull',
  'pixel-cat': 'Cat',
  'pixel-slime': 'Slime',
  'pixel-rocket': 'Rocket',
  'pixel-cactus': 'Cactus',
  'pixel-potion': 'Potion',
  'pixel-star': 'Star',
};

// The picker shows one style at a time. Robots are the ones with a screen for
// a face. Creatures are the animals, and Clippy, who is alive too. Voxel are the ones
// built from cubes. Discarded holds the ones set aside: it comes last. Every
// other character is a shape.
export const STYLES = { shapes: 'Shapes', robots: 'Robots', creatures: 'Creatures', voxel: 'Voxel', discarded: 'Discarded' };
const IN_STYLE = { robots: ['robot', 'pet', 'phone', 'tv', 'computer', 'helmet', 'bulb', 'monitor', 'boombox', 'rover', 'handheld', 'top', 'unicycle', 'floppy-bot', 'ufo-2'], discarded: ['mushroom', 'floppy', 'crystal-kite', 'crystal-scoop-wide'], creatures: ['bear', 'dog', 'frog', 'penguin-2', 'owl', 'duck', 'elephant', 'octopus', 'hedgehog', 'clippy'], voxel: ['invader', 'pixel-heart', 'pixel-skull', 'pixel-cat', 'pixel-slime', 'pixel-rocket', 'pixel-cactus', 'pixel-potion', 'pixel-star'] };
export const styleOf = (character) => Object.keys(IN_STYLE).find((style) => IN_STYLE[style].includes(character)) || 'shapes';
// Robots and voxel characters go bare: accessories are not offered for them
// and they never wear one.
export const canWear = (character) => !['robots', 'voxel'].includes(styleOf(character));

export const HEAD = {
  none: 'None',
  cap: 'Cap',
  beanie: 'Beanie',
  headband: 'Headband',
  bandana: 'Bandana',
  headphones: 'Headphones',
  pencil: 'Pencil',
};

export const FACE = {
  none: 'None',
  glasses: 'Glasses',
  goggles: 'Goggles',
  shades: 'Shades',
  cateye: 'Cat-eye',
  diamond: 'Diamonds',
};

export const BODY = {
  none: 'None',
  bowtie: 'Bow tie',
};
