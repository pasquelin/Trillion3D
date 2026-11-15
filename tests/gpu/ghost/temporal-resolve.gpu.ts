// The temporal resolve leaves no trail (#1598), on its chart (`bench/kit/charts/temporal-resolve.ts`):
// a saturated green bar before a grey wall, a grey pillar before it. The bar slides and stops, the
// camera strafes past the pillar and stops, or both, at 12, 30 and 120 images a second
// (`ghostProof.ts` asserts, `ghostPage.ts` reads). At rest the moved world draws the fresh world's
// image, and its wake reads no green past the room's once the temporal history's forgetting images
// have passed (`taaForgettingImages`); in motion, no pixel the bar left two images before or more
// holds more of its green than the room does anywhere (`ghostPasses.ts`).
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/temporal-resolve.gpu.ts
//
// Mutant, red on the wake: the history no longer held to the image's neighbourhood box, the bar's
// green kept where it uncovers the wall —
//   sed -i '' 's/let clamped=clamp(past.color,lo,hi);/let clamped=past.color;/' packages/sdk-browser/src/post/taa/resolveWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'temporal-resolve',
  'a bar that moved and stopped, under a still or a strafing camera, leaves no trail in the temporal history',
)
