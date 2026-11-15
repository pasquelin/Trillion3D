// The shadow cache leaves no trail (#1598), on its chart (`bench/kit/charts/shadow-cache.ts`): a
// self-lit white block glides and stops above a white mat under the sun and a lamp overhead, both
// casting shadows — the clipmap's cache and a local light's —, the temporal resolve off; beside it
// its twin, whose block casts no shadow till the stop, on the same sequences (`ghostPlay.ts`). The
// maps keep pages, no image: a moved placement's old and new boxes are staled and drawn again the
// image it moves (`ghostPasses.ts`), so no pixel a shadow left is darker than the twin's, and after
// the stop the image is the twin's to the bit (`ghostProof.ts` asserts). The lamp proof
// (`tests/gpu/vsm/animated-caster-trails.gpu.ts`) stays as it is.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/shadow-cache.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/shadow-cache.gpu.ts
//
// Mutant, red on the wake: a placement that moved no longer stales the pages of its old box, its
// shadow kept where it was —
//   sed -i '' 's/emitBox(wasBox,dynamicWas,ALL_VIEWS,wasWord,roots.disableSq);//' packages/sdk-browser/src/lighting/shadows/casters/castDiffWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'shadow-cache',
  'a block that moved and stopped leaves none of its shadows, the sun’s or a lamp’s, where they fell',
)
