// A rough reflection leaves no trail (#1598), on its chart (`bench/kit/charts/rough-reflection.ts`,
// the world of `reflection.ts`): a glowing blue block glides and stops over brushed metal of
// roughness 0.3, its reflection blurred, the temporal resolve off. The same law as the mirror's,
// the presence law (`mirror-reflection.gpu.ts`), on a lobe whose history is held to the
// neighbourhood's centre ± its extent and whose rays are noisy: no pixel the blurred reflection left
// differs from a world that always stood there but by the two histories' residue and the display's
// dither, and none over a block by its mean past the residue — a pixel's own noise averages out
// over a block, a reflection left behind does not —; from `imagesToForget` of the setting's images
// after the stop on, every pixel is the rest's to that tolerance (`ghostPasses.ts`, `tolerance.ts`;
// `ghostProof.ts` asserts).
//
// At the mirror's presets: fine — balanced's row alike —, max, cinematic; none at smooth.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/rough-reflection.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/rough-reflection.gpu.ts
//
// Mutant, red on the wake: the rough lobe's history no longer held to the neighbourhood's box —
//   sed -i '' 's/let clamped=mix(clamp(hitY,lo,hi),clamp(surfaceY,lo,hi),alpha);/let clamped=history;/' packages/sdk-browser/src/lighting/reflections/temporalWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'rough-reflection',
  'a block that moved and stopped over rough metal leaves no blurred reflection where it passed',
)
