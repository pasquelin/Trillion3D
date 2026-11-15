// The indirect light leaves no trail (#1598), on its chart (`bench/kit/charts/indirect-light.ts`): a
// matte red box slides and stops on a white mat, its bounce tinting the mat, the temporal resolve
// off; beside it its twin, whose box is a grey till the stop, on the same sequences (`ghostPlay.ts`).
// The probes state no number of images for the light a mover leaves: a pixel the box left is the
// twin's to the bit, in motion and after the stop, till they state one (`ghostPasses.ts`, `follows`);
// from the probes' forgetting images after the stop on (`imagesToForget`), the image is the twin's,
// every channel, to the two histories' residue (`ghostProof.ts` asserts). Red today on the probes'
// lag behind a mover.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/indirect-light.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/indirect-light.gpu.ts
//
// Mutant, red on the wake at rest: the new light enters the history at a tenth of its share, which
// the history then forgets ten times slower than it states —
//   sed -i '' 's/weight,select(longest,4.0\*longest,leans)+1.0);/weight,select(longest,4.0*longest,leans)+1.0)*0.1;/' packages/sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'indirect-light',
  'a box that moved and stopped leaves no tint of its bounced light where it stood',
)
