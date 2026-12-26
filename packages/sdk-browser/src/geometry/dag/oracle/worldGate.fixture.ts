import type { PackedDag } from '../types.ts'
import { placementDraws } from '../worlds/worldLinks.ts'

/** The CPU mirror of `worldCovers` (`../shader/worldGateWgsl.ts`): whether a placement opens
 *  nothing, by the host's own rule (`placementDraws`, `../worlds/worldLinks.ts`) — the shader it is
 *  proved against is the one written apart. */
export const oracleWorldCovers = (packed: PackedDag) => (w: number) =>
  packed.world ? !placementDraws(packed.world, w) : false
