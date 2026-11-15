// The contact shadow leaves no trail (#1598), on its chart (`bench/kit/charts/contact-shadow.ts`): a
// self-lit white block slides and stops on a white mat, the sun's contact shadow darkening the mat
// at its foot. The contact shadow keeps no history of its own: its grain is resolved by the temporal
// antialiasing, whose history is the only one that can hold it — so the forgetting asserted is the
// resolve's (`ghostPasses.ts`). At rest the moved world draws the fresh world's image, and the mat it
// left reads no darkness past the room's once `taaForgettingImages` have passed; in motion, no pixel
// the block left two images before or more is darker than the room anywhere (`ghostProof.ts`
// asserts, `ghostPage.ts` reads; 42 small worlds, by estimate 15 to 25 minutes).
//
//   node bench/dawn/proofs.ts tests/gpu/ghost/contact-shadow.gpu.ts
//
// Mutant, red on the wake: the resolve's history no longer held to the image's neighbourhood box, the
// contact shadow's darkness kept where the block uncovers the mat — the one history that holds it —
//   sed -i '' 's/let clamped=clamp(past.color,lo,hi);/let clamped=past.color;/' packages/sdk-browser/src/post/taa/resolveWgsl.ts
import { proveChart } from './ghostProof.ts'

proveChart(
  'contact-shadow',
  'a block that moved and stopped leaves no contact shadow where it stood, through the resolve that smooths it',
)
