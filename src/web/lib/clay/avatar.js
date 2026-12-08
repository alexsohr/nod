// Public entry point. One call, one avatar:
//
//   const avatar = createAvatar(element, {
//     character: 'blob',
//     color: 'pink',
//     head: 'none', face: 'none', body: 'none',
//     state: 'idle',          // see STATES
//   });
//   avatar.set({ state: 'thinking' });
//   avatar.set(otherAgent, { instant: true }); // swap to a different agent: no morph, no pop
//   avatar.poke();
//   avatar.destroy();
//
//   avatar.pause(); // settle into the still pose of its state and hold it
//   avatar.play();
//
// Options: { animated: false } draws one still frame, { paused: true } starts
// an animated avatar at rest, { ground: true } adds a contact shadow,
// { ghost: true } fades the character so what it wears stands out.
//
// Avatars are drawn with WebGL. Without it nothing is drawn: clayAvailable() says which.

import { Rig, STATES, THINKING_VARIANTS, restPose, ticker } from './rig.js';
import { CHARACTERS, STYLES, styleOf, HEAD, FACE, BODY } from './catalog.js';
import { createClay, clayAvailable, subscribeClayAvailability } from './clay.js';

export { STATES, THINKING_VARIANTS, STYLES, styleOf, clayAvailable, subscribeClayAvailability };

const labels = (obj) => Object.entries(obj).map(([id, label]) => ({ id, label }));

// What people can change, in panel order.
export const OPTIONS = [
  { key: 'character', label: 'Character', items: labels(CHARACTERS) },
  { key: 'head', label: 'Head', items: labels(HEAD) },
  { key: 'face', label: 'Face', items: labels(FACE) },
  { key: 'body', label: 'Body', items: labels(BODY) },
];

// How long a paused avatar keeps drawing while it comes to rest, in seconds.
const SETTLE = 0.9;

// Stands in for the renderer when WebGL is unavailable.
const BLANK = { update() {}, render() {}, destroy() {} };

export function createAvatar(host, config, opts = {}) {
  const animated = opts.animated !== false;
  let cfg = { ...config };
  const rig = new Rig();
  rig.setState(cfg.state || 'idle');

  const renderer = clayAvailable() ? createClay(host, cfg, { ...opts, animated }) : BLANK;

  // A paused avatar does not stop dead. It keeps drawing for a moment with
  // the motion taken out, so it comes to rest in the still pose of its state.
  let playing = animated;
  let settling = 0;
  const settle = () => {
    settling = SETTLE;
    ticker.add(api);
  };

  const api = {
    set(patch, { instant = false } = {}) {
      const prev = cfg;
      cfg = { ...cfg, ...patch };
      if (Object.keys(patch).some((k) => k !== 'state' && patch[k] !== prev[k])) renderer.update(cfg, instant);
      if ('state' in patch && cfg.state !== rig.state) rig.setState(cfg.state);
      if (!animated) renderer.render(restPose(), 0);
      else if (!playing) settle();
    },
    play() {
      if (playing || !animated) return;
      playing = true;
      rig.steady(false);
      ticker.add(api);
    },
    pause() {
      if (!playing) return;
      playing = false;
      rig.steady(true);
      settle();
    },
    replay() {
      rig.setState(rig.state);
    },
    // Draws one given pose; used to lay motion out as a filmstrip.
    still(pose) {
      renderer.render(pose, 0);
    },
    poke() {
      rig.poke();
    },
    look(v) {
      rig.look = v;
    },
    tick(dt, reduced) {
      if (!playing && (settling -= dt) <= 0) ticker.remove(api);
      renderer.render(rig.step(dt, reduced || !playing), dt);
    },
    destroy() {
      ticker.remove(api);
      renderer.destroy();
    },
  };

  if (!animated) renderer.render(restPose(), 0);
  else if (opts.paused) api.pause();
  else ticker.add(api);
  return api;
}
