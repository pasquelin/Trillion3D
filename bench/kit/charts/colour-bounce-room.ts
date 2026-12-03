/**
 * COLOUR BOUNCE IN A ROOM (#1598), a chart of the colour bounce (`bounceChart.ts`): a white room
 * lit by one lamp at its ceiling, its left wall red, its right wall green, a tall and a short white
 * block near them, a blue column sliding to and fro across its back (`roomSituation`). Its ghost
 * proof walks it (`tests/gpu/ghost/colour-bounce-room.gpu.ts`).
 *
 * The tint each receiver should show, by the hand estimate (`bounceChart.ts`): a lamp of 48 cd
 * 2.95 m up, its light fading from its axis (5.6 under it) to none at its cone's edge, a radian
 * off, so no arc of it shows on a wall: the red wall's lower half takes about 0.9. The tall block's
 * face toward it, half a metre off, sees it fill ~70 % of its view and takes no direct light: red
 * 0.69 × 0.9 × 0.7 ≈ 0.43 over ~0.3 of its own, red about two and a half times its green — a plain
 * red face; the short block's face toward the green wall about twice green. The floor 0.3 m off the
 * red wall: ~35 % of its view, 0.22 over ~1 direct, +20 % red. The back wall half a metre over the
 * column's top, where the lamp gives little: the top, lit ~5, fills ~10 % of its view, blue ≈ 0.35
 * over ~0.7 of its own, +50 % blue, following the column.
 */
import { bounceChart } from './bounceChart.ts'
import { roomSituation } from './bounceSituations.ts'
import { ROOM_WALK } from './bounceWalks.ts'

export const colourBounceRoom = bounceChart({
  id: 'colour-bounce-room',
  title: 'Colour bounce: a room of red and green walls',
  shows:
    'A white room under one lamp, its left wall red and its right wall green, a blue column sliding to and fro along its back. Indirect light off takes the tints away.',
  right:
    'The white blocks and the floor take the red or the green of the wall beside them, steady. Over the column the back wall turns blue, following it as a rough shape of it, never coming and going, and no blue stays where it was.',
  owed: 'the lead of #1598: the tint of the room’s white blocks, floor and back wall against the engine’s reference render',
  situation: roomSituation,
  walk: ROOM_WALK,
})
