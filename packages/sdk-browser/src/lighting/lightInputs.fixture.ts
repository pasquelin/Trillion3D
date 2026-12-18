// A session whose light inputs (`lightInputsReady.ts`) wait on nothing but what is named: no light, no paged shadow.
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'

/** A session with `pending` texture tiles waiting at both levels and its textures `converging` or not,
 *  on `device` where one is given. */
export const inputsWorld = (pending = 0, converging = false, device?: GPUDevice) =>
  ({
    lights: {
      store: { count: 0, unlit: false, shadowedSuns: 0, shadowedLocals: 0 },
      pagedShadow: undefined,
    },
    vis: { textures: { counters: { pending, pendingCoarse: pending } } },
    run: { textureConverging: converging },
    context: {},
    gpu: { device },
  }) as unknown as WebgpuPagesRuntime
