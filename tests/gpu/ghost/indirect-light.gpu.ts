// The indirect light leaves no trail (#1598), on its chart (`bench/kit/charts/indirect-light.ts`): a
// matte red box slides and stops on a white mat, its bounce tinting the mat, the temporal resolve
// off. At rest the moved world draws the fresh world's image, and the mat it left reads no red past
// the room's once the probes' forgetting images have passed (`imagesToForget`, `ghostPasses.ts`);
// in motion the red each band holds is printed: the probes state no number of images for it
// (`ghostProof.ts` asserts, `ghostPage.ts` reads; 42 small worlds, by estimate 15 to 25 minutes).
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/indirect-light.gpu.ts
//
// Mutant, red on the wake at rest: the new light enters the history at a tenth of its share, which
// the history then forgets ten times slower than it states —
//   sed -i '' 's/weight,select(longest,4.0\*longest,leans)+1.0);/weight,select(longest,4.0*longest,leans)+1.0)*0.1;/' packages/sdk-browser/src/lighting/bounce/screen/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'indirect-light',
  'a box that moved and stopped leaves no tint of its bounced light where it stood',
)
