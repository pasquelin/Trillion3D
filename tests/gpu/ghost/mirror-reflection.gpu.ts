// A mirror's reflection leaves no trail (#1598), on its chart
// (`bench/kit/charts/mirror-reflection.ts`, the world of `reflection.ts`): a glowing blue block
// glides and stops over a mirror floor, the temporal resolve off; beside it its twin, whose block
// is a grey till the stop, on the same sequences (`ghostPlay.ts`). Where the block's reflection
// left the pixel neither history is kept (`historyMover`): no pixel it left differs from the twin's
// past the motion blur's streak by more than the two histories' residue, and from `imagesToForget`
// of the setting's images after the stop on, the image is the twin's to the two histories' residue
// (`ghostPasses.ts`; `ghostProof.ts` asserts).
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/mirror-reflection.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/mirror-reflection.gpu.ts
//
// Mutant, red on the wake: a history that reflected the mover kept where its reflection left the
// pixel (both drops of `historyMover` removed) —
//   sed -i '' -e 's/if(fromSurface.mover){fromSurface.valid=false;}//' -e 's/if(fromHit.mover&&!moverHit){fromHit.valid=false;}//' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'mirror-reflection',
  'a block that moved and stopped over a mirror leaves no reflection where it passed',
)
