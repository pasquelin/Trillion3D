// The temporal resolve leaves no trail (#1598), on its chart
// (`bench/kit/charts/temporal-resolve.ts`): a saturated green bar before a grey wall, a grey pillar
// before it. The bar slides and stops, the camera strafes past the pillar and stops, or both, slow,
// normal and very fast, at 12 and 120 images a second, and at 30 at the normal speed
// (`ghostProof.ts` asserts and plans, `ghostPage.ts` reads), each beside its twin, whose bar is a
// grey till the stop (`ghostPlay.ts`), on the same sequences. In motion and after the stop, no
// pixel the bar left differs from the twin's past the motion blur's streak by more than the two
// histories' residue, the tail under it said: a disoccluded pixel restarts its history (`restarts`,
// `post/taa/resolveWgsl.ts`); from the history's forgetting images on (`taaForgettingImages`), the
// image is the twin's, every channel, to the two histories' residue (`ghostPasses.ts`).
//
// At each preset, the smoothing's row its own (`QUALITY_LEVELS.edgeSmoothing`: low, medium, high,
// max, and max with the history in half floats): smooth, balanced, fine, max, cinematic.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/temporal-resolve.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/temporal-resolve.gpu.ts
//
// Mutant, red on the pixels the bar left: a disoccluded pixel keeps its history, and the history is
// no longer held to the image's neighbourhood box —
//   sed -i '' -e 's/let restarts=offScreen||(disoccluded&&!resurrected);/let restarts=offScreen;/' -e 's/let clamped=clamp(past.color,lo,hi);/let clamped=past.color;/' packages/sdk-browser/src/post/taa/resolveWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'temporal-resolve',
  'a bar that moved and stopped, under a still or a strafing camera, leaves no trail in the temporal history',
)
