// The colour bounce follows its mover in a room (#1598), on its chart
// (`bench/kit/charts/colour-bounce-room.ts`): the blue column sliding across the room's back under
// its lamp, read as every colour bounce chart is (`bounceProof.ts`).
//
//   TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_PRESET=fine node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-room.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-room.gpu.ts
import { proveBounce } from './bounceProof.ts'

await proveBounce('colour-bounce-room', 'room')
