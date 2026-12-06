import type { BotStatus } from '../../shared/bots';
import type { ClayAvatarState } from './clay/avatar.js';

export {
  createAvatar,
  clayAvailable,
  OPTIONS as clayOptions,
  STYLES as clayStyles,
  styleOf as clayStyleOf,
  canWear as clayCanWear,
  STATES as clayStates,
} from './clay/avatar.js';
export { COLORS as clayColors, roles as clayRoles } from './clay/palette.js';
export type { ClayAvatarInstance, ClayAvatarState } from './clay/avatar.js';
export type { ClayColorEntry } from './clay/palette.js';

export function clayStateOf(status?: BotStatus): ClayAvatarState {
  if (status === 'working') return 'working';
  if (status === 'needs_you') return 'asking';
  if (status === 'failed') return 'stuck';
  return 'idle';
}
