import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { slotGateRuns } from '../../../session/moduleGates.ts'

/**
 * Whether the virtual textures module lets the session stream its textures: the world's word, read
 * live (`EngineContext.virtualTexturesGate`); absent — a session no world opened —, it does. The one
 * reading the scene's programs' feedback variant (`wantsFeedback`), the image's publish of its
 * feedback, the seat's passes and warm-up asks (`SeatOptions.streams`), the pools' growth, the
 * barrier's convergence, the image's hearing and the settling's wait for the tiles named share.
 */
export const texturesStream = (rt: Pick<WebgpuPagesRuntime, 'context'>) =>
  slotGateRuns(rt.context.virtualTexturesGate)
