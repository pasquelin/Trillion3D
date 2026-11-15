// A rough reflection leaves no trail (#1598), on its chart (`bench/kit/charts/rough-reflection.ts`,
// the world of `reflection.ts`): a glowing blue block glides and stops over brushed metal of
// roughness 0.3, its reflection blurred, the temporal resolve off; beside it its twin, whose block
// is a grey till the stop, on the same sequences (`ghostPlay.ts`). The same law as the mirror's
// (`mirror-reflection.gpu.ts`), on a lobe whose history is held to the neighbourhood's centre ± its
// extent and whose rays are noisy: no pixel the blurred reflection left differs from the twin's by
// more than the two histories' residue, and from `imagesToForget` of the setting's images after the
// stop on, the image is the twin's to the two histories' residue (`ghostPasses.ts`; `ghostProof.ts`
// asserts).
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/rough-reflection.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/rough-reflection.gpu.ts
//
// Mutant, red on the wake: the rough lobe's history no longer held to the neighbourhood's box —
//   sed -i '' 's/let clamped=mix(clamp(hitY,lo,hi),clamp(surfaceY,lo,hi),alpha);/let clamped=history;/' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'rough-reflection',
  'a block that moved and stopped over rough metal leaves no blurred reflection where it passed',
)
