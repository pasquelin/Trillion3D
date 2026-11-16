// The colour bounce follows its mover in the sun (#1598), on its chart
// (`bench/kit/charts/colour-bounce-sunlit-panel.ts`): the green panel sliding along the white wall,
// read as every colour bounce chart is (`bounceProof.ts`).
//
//   TRILLION3D_GHOST_REGIME=plain TRILLION3D_GHOST_PRESET=fine node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-sunlit-panel.gpu.ts
//   TRILLION3D_GHOST_REGIME=page node bench/dawn/proofs.ts tests/gpu/ghost/colour-bounce-sunlit-panel.gpu.ts
import { proveBounce } from './bounceProof.ts'

await proveBounce('colour-bounce-sunlit-panel', 'sunlit panel')
