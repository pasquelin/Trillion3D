// The colour bounce follows its mover (#1598): the ghost proof of each of its charts
// (`bench/kit/charts/bounceChart.ts`), walked as `bounceWalks.ts` walks it, one proof file a chart
// (`colour-bounce-room.gpu.ts`, `colour-bounce-sunlit-panel.gpu.ts`, `colour-bounce-lamps.gpu.ts`,
// `colour-bounce-car.gpu.ts`) — its mover from its way's start to its middle at the chart's speed
// and twice it, at 60 images a second, the camera strafed, both. Every pass a page runs is on
// (`'every'`), so the chart is read by the presence law (`presencePlay.ts`), against worlds that
// always stood at the poses it shows (`references.ts`): its light and its shade follow the mover as
// a rough shape of it, nothing stays where it was, nothing comes and goes like smoke — at each
// instant, the pixels the mover's boxes left (the white its hue tinted, the floor between) and the
// room they never covered are the reference's where it is smooth, to its tolerance (`tolerance.ts`:
// each pixel to two histories' residue, the display's dither and a step of the history's store, a
// block's mean to the residue); after the stop, from the slowest pass's forgetting images on, every
// pixel is the rest's.
//
// The pass it judges is the bounce (`judges`): it is proved at the presets the screen probes gather
// it by a row of their own (`SCREEN_PROBE_PRESET_LEVELS`, `max` the defaults'): fine, max,
// cinematic — 3 presets × 2 regimes a chart, 6 runs of 6 cases, the four charts' 24 runs some 3
// hours plain alone by the lead's estimate of 8 minutes a preset; `TRILLION3D_GHOST_PRESET=fine`
// plays the owner's. None at smooth, which has no bounce; balanced owed a law: the irradiance field
// gathers it there (`ghostPasses.ts`, `PassLaw.owed`). The charts are built at run time of boxes
// (`geometry.box`): they have no scene trace through triangles, so their probes' rays leaving the
// screen are marched through the global distance field — the path a compiled scene's rays, cast
// through its triangles, never take (measured by the lead at fine: `traceScene`, no scene cull, no
// movers' listing). The traced path is owed a case of its own, a compiled scene of these charts.
//
// RED today: the bounce lags its mover — on the room's back wall (`colour-bounce-room.gpu.ts`) the
// tint behind the moving column stands 13 to 20 levels (the sum of three channels, 4 × 4 means)
// from its image at rest, as the lead measured, past the residue over a block. What turns it green
// is the bounce's recode: the probes' history keeps no light a mover left past the images they
// state to follow it (none stated: none) and builds the light it brings within them, so at every
// instant read the white by each mover is a world's that always stood there.
//
// Mutant, red again on the wake at rest once the recode turns it green: the new light enters the
// probes' history at a tenth of its share, which the history then forgets ten times slower than it
// states (today's line; the recode names its own) —
//   sed -i '' 's/weight,select(longest,4.0\*longest,leans)+1.0);/weight,select(longest,4.0*longest,leans)+1.0)*0.1;/' packages/sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts
import { SPEED } from '../../../bench/kit/charts/bounceChart.ts'
import { proveChart } from './ghostProof.ts'

/** The movers' speeds, metres a second by name: the charts' default, and twice it. */
const SPEEDS = { [`${SPEED}mps`]: 1, [`${2 * SPEED}mps`]: 2 }
const PLAN = [{ cadence: 60, speeds: SPEEDS }]

/** The ghost proof of the colour bounce's chart `id`, its tests named by `what` it shows. */
export const proveBounce = (id: string, what: string) =>
  proveChart(id, `the bounce of a coloured mover follows it and stays nowhere it was, ${what}`, {
    plans: { plain: PLAN, page: PLAN },
    judges: 'bounce',
  })
