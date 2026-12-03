/**
 * COLOUR BOUNCE OF A CAR (#1598), a chart of the colour bounce (`bounceChart.ts`): a red car of
 * blocks (`blockCar.ts`) driving to and fro a metre off a white wall, its sunlit side toward it, a
 * blue one parked by it (`carSituation`) — where the car's chart shows a tint of 2 %, its wall grey
 * and the car's face toward it in shade. Its ghost proof walks it
 * (`tests/gpu/ghost/colour-bounce-car.gpu.ts`).
 *
 * The tint each receiver should show, by the hand estimate (`bounceChart.ts`): the car's side a
 * metre off the wall, sunlit at 1.6, its red body and roof fill ~20 % of the wall's view at the
 * body's height, 0.69 × 1.6 × 0.2 ≈ 0.22 over ~0.7, +30 % red over about the car's length; the
 * parked blue car's alike in blue.
 */
import { bounceChart } from './bounceChart.ts'
import { carSituation } from './bounceSituations.ts'
import { CAR_WALK } from './bounceWalks.ts'

export const colourBounceCar = bounceChart({
  id: 'colour-bounce-car',
  title: 'Colour bounce: cars beside a white wall',
  shows:
    'A blue car stands parked and a red one drives to and fro beside a white wall whose face is in shade. Indirect light off takes the tints away.',
  right:
    'The wall by the parked car turns blue, steady. By the red car it turns red over about the car’s length, following it, never coming and going, and no red stays where it was.',
  owed: 'the lead of #1598: the tint of the white wall by each car against the engine’s reference render',
  situation: carSituation,
  walk: CAR_WALK,
})
