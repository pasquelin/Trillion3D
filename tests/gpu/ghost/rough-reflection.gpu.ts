// A rough reflection leaves no trail (#1598), on its chart (`bench/kit/charts/rough-reflection.ts`,
// the world of `reflection.ts`): a glowing blue block glides and stops over brushed metal of
// roughness 0.3, its reflection blurred, the temporal resolve off. The same checks as the mirror's
// (`mirror-reflection.gpu.ts`), on a lobe whose history is held to the neighbourhood's centre ± its
// extent and whose rays are noisy: no blue past the room's where the blurred reflection no longer
// is, at rest past `imagesToForget` of the setting's images, in motion past one image
// (`ghostPasses.ts`; 43 small worlds, by estimate 15 to 25 minutes).
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/rough-reflection.gpu.ts
//
// Mutant, red on the wake: the rough lobe's history no longer held to the neighbourhood's box —
//   sed -i '' 's/let clamped=mix(clamp(hitY,lo,hi),clamp(surfaceY,lo,hi),alpha);/let clamped=history;/' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'rough-reflection',
  'a block that moved and stopped over rough metal leaves no blurred reflection where it passed',
)
