// A mirror's reflection leaves no trail (#1598), on its chart (`bench/kit/charts/mirror-reflection.ts`,
// the world of `reflection.ts`): a glowing blue block glides and stops over a mirror floor, the
// temporal resolve off. At rest the moved world draws the fresh world's image, and the mirror reads
// no blue past the room's where the block's reflection no longer is once `imagesToForget` of the
// setting's images have passed; in motion, no pixel its reflection left two images before or more
// holds more blue than the room anywhere (`ghostPasses.ts`; `ghostProof.ts` asserts, `ghostPage.ts`
// reads; 42 small worlds, by estimate 15 to 25 minutes).
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/mirror-reflection.gpu.ts
//
// Mutant, red on the wake: a history that reflected the mover kept where its reflection left the
// pixel (both drops of `historyMover` removed) —
//   sed -i '' -e 's/if(fromSurface.mover){fromSurface.valid=false;}//' -e 's/if(fromHit.mover&&!moverHit){fromHit.valid=false;}//' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'mirror-reflection',
  'a block that moved and stopped over a mirror leaves no reflection where it passed',
)
