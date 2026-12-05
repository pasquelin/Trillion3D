// What the traced translucency's tests stand on: the limits a device grants the stage at, and the
// scene trace the lighting would make for an image, standing in for it.
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { sceneMaskBindings } from '../../../lighting/rays/sceneTrace/sceneMaskWgsl.ts'

/** What the trace's layouts bind, on a device that grants the stage. */
export const GRANTS = {
  maxStorageBuffersPerShaderStage: 10,
  maxSampledTexturesPerShaderStage: 48,
  maxStorageTexturesPerShaderStage: 8,
}

/** The scene trace of the image `frame` the lighting would make, standing in: its nodes, its
 *  any-hit test's reads and its hold of the graph masks, which hands the kernels of none. */
export function sceneRays(frame: number) {
  const lanes = sceneMaskBindings(0).color.lanes.length
  return {
    frame,
    mirrorsAlone: false,
    views: { nodes: {}, frames: {}, worlds: {}, tree: {} },
    sceneTrace: {
      params: {},
      geometry: {},
      table: {},
      maskReads: {
        sampler: {},
        table: {},
        frame: {},
        color: { views: Array.from({ length: lanes }, () => ({})), pages: { buffer: {} } },
      },
      maskHold: {
        use: (_id: string, _key: string, make: (programs: typeof NO_SCENE_MASKS) => unknown) => ({
          kernel: make(NO_SCENE_MASKS),
        }),
      },
    },
  }
}
