// The colour bounce follows its mover in the street (#1598), on its chart
// (`bench/kit/charts/colour-bounce-car.ts`): the red car driving along the white wall, read as
// every colour bounce chart is (`bounceProof.ts`).
//
//   TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_PRESET=fine node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-car.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-car.gpu.ts
import { proveBounce } from './bounceProof.ts'

await proveBounce('colour-bounce-car', 'car')
