// The shadow cache leaves no trail (#1598), on its chart (`bench/kit/charts/shadow-cache.ts`): a
// self-lit white block glides and stops above a white mat under the sun and a lamp overhead, both
// casting shadows — the clipmap's cache and a local light's —, the temporal resolve off. At rest the
// moved world draws the fresh world's image, and the mat its shadows left reads no darkness past the
// room's from the first image after the stop; in motion, no pixel a shadow left one image before or
// more is darker than the room anywhere — the old box's pages are staled the image the block moves
// (`ghostPasses.ts`; `ghostProof.ts` asserts, `ghostPage.ts` reads; 43 small worlds, by estimate 15
// to 25 minutes). The lamp proof (`tests/gpu/vsm/animated-caster-trails.gpu.ts`) stays as it is.
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/shadow-cache.gpu.ts
//
// Mutant, red on the wake: a placement that moved no longer stales the pages of its old box, its
// shadow kept where it was —
//   sed -i '' 's/emitBox(wasBox,dynamicWas,ALL_VIEWS,wasWord,roots.disableSq);//' packages/sdk-browser/src/lighting/shadows/casters/castDiffWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'shadow-cache',
  'a block that moved and stopped leaves none of its shadows, the sun’s or a lamp’s, where they fell',
)
