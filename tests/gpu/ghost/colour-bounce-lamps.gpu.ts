// The colour bounce follows its mover under lamps (#1598), on its chart
// (`bench/kit/charts/colour-bounce-lamps.ts`): the green lamp sweeping between the red and the blue
// over a white floor, read as every colour bounce chart is (`bounceProof.ts`). Its mover is a
// light: its boxes are its pool on the floor and the wall its pool tints, nothing of it seen; the
// pixels it left are those its pool lit and tinted — its direct light follows at once, so what
// stays there is the bounce —, the room it never covered the red and the blue pools and the white
// beyond, which smoke of its green would tint.
//
//   TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_PRESET=fine node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-lamps.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-lamps.gpu.ts
import { proveBounce } from './bounceProof.ts'

await proveBounce('colour-bounce-lamps', 'lamps')
