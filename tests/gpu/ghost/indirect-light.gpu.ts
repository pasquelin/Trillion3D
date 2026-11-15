// The indirect light leaves no trail (#1598), on its chart (`bench/kit/charts/indirect-light.ts`):
// a matte red box slides and stops on a white mat, its bounce tinting the mat, the temporal resolve
// off. The probes' bounce carries the red past what the chart boxes (`ghostPasses.ts`, `spreads`):
// the chart is read by the presence law (`presencePlay.ts`), against worlds that always stood at
// the poses it shows (`references.ts`), not beside a twin — a grey twin bounced none of the red, 30
// to 55 % of the pixels the box left differing from it at every age, and its red shown at the stop
// restarted its noise clock. The probes state no number of images for the light a mover leaves: a
// pixel the box left is the reference's, where it is smooth, to its tolerance — two histories'
// residue and the display's dither a pixel, the residue over a block (`tolerance.ts`) —, in motion
// and after the stop, till they state one (`ghostPasses.ts`, `follows`); from the probes'
// forgetting images after the stop on (`imagesToForget`), every pixel is the rest's to that
// tolerance (`ghostProof.ts` asserts). Red today on the probes' lag behind a mover.
//
// At each preset at which the screen probes gather the bounce by a row of their own
// (`SCREEN_PROBE_PRESET_LEVELS`, `max` the defaults'): fine, max, cinematic; none at smooth, which
// has no bounce; balanced owed: the irradiance field gathers it there, whose probes the engine
// states no images to forget a change in (`ghostPasses.ts`, `PassLaw.owed`), not judged by the
// probes' law. The box is a chart built at run time: the probes' rays leaving the screen are marched
// through the global distance field, not cast through a compiled scene's triangles.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/indirect-light.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/indirect-light.gpu.ts
//
// Mutant, red on the wake at rest: the new light enters the history at a tenth of its share, which
// the history then forgets ten times slower than it states —
//   sed -i '' 's/weight,select(longest,4.0\*longest,leans)+1.0);/weight,select(longest,4.0*longest,leans)+1.0)*0.1;/' packages/sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'indirect-light',
  'a box that moved and stopped leaves no tint of its bounced light where it stood',
)
