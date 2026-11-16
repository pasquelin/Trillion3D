/** THE GROUPS OF A STAGE THAT CASTS ITS RAYS THROUGH THE SCENE'S TRIANGLES, which the view probes'
 *  stage (`modules/bounce/viewProbes/traceTracedWgsl.ts`), the reservoirs' gather, the translucent reflections and
 *  the translucent surfaces' bounce bind alike: the imprints a hit reads, the scene trace, the fog. */
import type { RayFogBindings } from '../view/rayFog.ts'

/** Where the stage reads what a hit finds: the surface atlas's imprints alone, the global field neither marched nor bound. The cut's tables it
 *  traces beside sit at the culling's bindings (1, 6, 7 and 9). */
export const TRACE_TRACED_HIT = { group: 0, imprints: 16, instances: 25 } as const
/** The scene trace's group and its first binding in it. */
export const TRACE_TRACED_SCENE = { group: 2, first: 0 } as const

/** Where the stage reads the lights (the fog they hold), and the fog's cubemap and its sampler, where the height fog is laid over its rays. Clear of the
 *  layers of the imprints, which their library declares beside the imprints' bindings. */
export const TRACE_TRACED_FOG: RayFogBindings & { lights: number } = {
  cubemap: 26,
  sampler: 27,
  lights: 28,
}
