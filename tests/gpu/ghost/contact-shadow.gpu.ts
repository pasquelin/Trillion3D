// The contact shadow leaves no trail (#1598), on its chart (`bench/kit/charts/contact-shadow.ts`):
// a self-lit white block slides and stops on a white mat, the sun's contact shadow darkening the
// mat at its foot; beside it its twin, whose block casts no contact shadow till the stop, on the
// same sequences (`ghostPlay.ts`). The contact shadow keeps no history of its own: its grain is
// resolved by the temporal antialiasing, whose history is the only one that can hold it — so the
// law is the resolve's (`ghostPasses.ts`): no pixel the shadow left differs from the twin's past
// the motion blur's streak by more than the two histories' residue, and from `taaForgettingImages`
// after the stop on the image is the twin's, every channel, to the two histories' residue
// (`ghostProof.ts` asserts).
//
// At each preset of the smoothing that holds the contact shadow (`QUALITY_LEVELS.edgeSmoothing`):
// smooth, balanced, fine, max, cinematic; the contact shadow's own settings are no row of the
// quality table, the same at every preset.
//
//   TRILLION3D_GHOST_REGIME=plain node bench/dawn/proofs.ts tests/gpu/ghost/contact-shadow.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/contact-shadow.gpu.ts
//
// Mutant, red on the wake: the resolve's history no longer held to the image's neighbourhood box, the
// contact shadow's darkness kept where the block uncovers the mat — the one history that holds it —
//   sed -i '' 's/let clamped=clamp(past.color,lo,hi);/let clamped=past.color;/' packages/sdk-browser/src/post/taa/resolveWgsl.ts
import { proveChart } from './ghostProof.ts'

await proveChart(
  'contact-shadow',
  'a block that moved and stopped leaves no contact shadow where it stood, through the resolve that smooths it',
)
