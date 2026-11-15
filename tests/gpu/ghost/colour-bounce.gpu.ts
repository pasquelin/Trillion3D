// The colour bounce follows its mover (#1598), on its chart (`bench/kit/charts/colour-bounce.ts`),
// each situation a case set (`situate`, `bounceWalks.ts`): the blue column sliding across the
// room's back under its lamp, the green panel along the white wall in the sun, the green lamp
// sweeping between the red and the blue over a white floor, the red car along the white wall —
// each mover from its way's start to its middle at the chart's speed and twice it, at 60 images a
// second, the camera strafed, both. Every pass a page runs is on (`'every'`), so the chart is read
// by the presence law (`presencePlay.ts`), against worlds that always stood at the poses it shows
// (`references.ts`): its light and its shade follow the mover as a rough shape of it, nothing
// stays where it was, nothing comes and goes like smoke — at each instant, the pixels the mover's
// boxes left (the white its hue tinted, the floor between) and the room they never covered are
// the reference's where it is smooth, to its tolerance (`tolerance.ts`: each pixel to two
// histories' residue, the display's dither and a step of the history's store, a block's mean to the
// residue); after the stop, from the slowest pass's forgetting images on, every pixel is the
// rest's. The lamp's mover is a light: its boxes are its pool on the floor and the wall its pool
// tints, nothing of it seen; the pixels it left are those its pool lit and tinted — its direct
// light follows at once, so what stays there is the bounce —, the room it never covered the red
// and the blue pools and the white beyond, which smoke of its green would tint.
//
// The pass it judges is the bounce (`judges`): it is proved at the presets the screen probes gather
// it by a row of their own (`SCREEN_PROBE_PRESET_LEVELS`, `max` the defaults'): fine, max,
// cinematic — 4 situations × 3 presets × 2 regimes, 24 runs of 6 cases, by the lead's estimate of 8
// minutes a preset some 3 hours plain alone; `TRILLION3D_GHOST_PRESET=fine` plays the owner's. None
// at smooth, which has no bounce; balanced owed a law: the irradiance field gathers it there
// (`ghostPasses.ts`, `PassLaw.owed`). The chart is built at run time of boxes (`geometry.box`): it
// has no scene trace through triangles, so its probes' rays leaving the screen are marched through
// the global distance field — the path a compiled scene's rays, cast through its triangles, never
// take (measured by the lead at fine: `traceScene`, no scene cull, no movers' listing). The traced
// path is owed a case of its own, a compiled scene of these situations.
//
// RED today: the bounce lags its mover — on the room's back wall the tint behind the moving column
// stands 13 to 20 levels (the sum of three channels, 4 × 4 means) from its image at rest, as the
// lead measured, past the residue over a block. What turns it green is the bounce's recode: the
// probes' history keeps no light a mover left past the images they state to follow it (none
// stated: none) and builds the light it brings within them, so at every instant read the white by
// each mover is a world's that always stood there.
//
//   TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_PRESET=fine node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce.gpu.ts
//
// Mutant, red again on the wake at rest once the recode turns it green: the new light enters the
// probes' history at a tenth of its share, which the history then forgets ten times slower than it
// states (today's line; the recode names its own) —
//   sed -i '' 's/weight,select(longest,4.0\*longest,leans)+1.0);/weight,select(longest,4.0*longest,leans)+1.0)*0.1;/' packages/sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts
import { SITUATIONS } from '../../../bench/kit/charts/bounceSituations.ts'
import { SPEED } from '../../../bench/kit/charts/colour-bounce.ts'
import { proveChart } from './ghostProof.ts'

/** The movers' speeds, metres a second by name: the chart's default, and twice it. */
const SPEEDS = { [`${SPEED}mps`]: 1, [`${2 * SPEED}mps`]: 2 }
const PLAN = [{ cadence: 60, speeds: SPEEDS }]

for (const situation of SITUATIONS)
  await proveChart(
    'colour-bounce',
    `the bounce of a coloured mover follows it and stays nowhere it was, ${situation}`,
    { plans: { plain: PLAN, page: PLAN }, situation, judges: 'bounce' },
  )
