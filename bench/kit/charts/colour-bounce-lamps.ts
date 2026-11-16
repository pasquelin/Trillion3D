/**
 * COLOUR BOUNCE OF LAMPS (#1598), a chart of the colour bounce (`bounceChart.ts`): three spot lamps
 * aimed at a white floor a metre before a white wall under a dim sky, the red and the blue still,
 * the green sweeping to and fro between them (`lampSituation`). Its ghost proof walks it
 * (`tests/gpu/ghost/colour-bounce-lamps.gpu.ts`).
 *
 * The tint each receiver should show, by the hand estimate (`bounceChart.ts`): lamps of 20 cd
 * 2.6 m up, a pool's middle takes 3.0 in its lamp's colour, ~1.8 over the pool. The wall 0.6 m up
 * before a pool sees it fill ~27 % of its view: 0.85 × 1.8 × 0.27 ≈ 0.41 in that colour over ~0.15
 * of its own from the dim sky, the colour about 2.7 times the others; between two lamps their
 * glows add.
 */
import { bounceChart } from './bounceChart.ts'
import { lampSituation } from './bounceSituations.ts'
import { LAMP_WALK } from './bounceWalks.ts'

export const colourBounceLamps = bounceChart({
  id: 'colour-bounce-lamps',
  title: 'Colour bounce: coloured lamps over a white floor',
  shows:
    'A red and a blue lamp stand still over a white floor before a white wall, a green one sweeping to and fro between them. Indirect light off takes the tints away.',
  right:
    'The wall glows red or blue over each still lamp’s pool of light, steady. Over the green pool it glows green, following the lamp, never coming and going, and no green stays where it was.',
  owed: 'the lead of #1598: the tint of the white wall over each lamp’s pool against the engine’s reference render',
  situation: lampSituation,
  walk: LAMP_WALK,
})
