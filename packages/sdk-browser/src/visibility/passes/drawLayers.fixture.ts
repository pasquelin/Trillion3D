import { createPresentClasses } from '../../gpu/core/presentClasses.ts'
import { MAX_DRAW_SLOTS } from '../bins/contract.ts'

/** The resources drawVis binds into each slot's group, stand-ins alike for every session of
 *  `drawLayers.test.ts` and `drawLayersTwins.test.ts`. */
export function boundResources() {
  return {
    visBindGroupLayout: {},
    concatPos: {},
    concatUv: {},
    // The float pool's normal atlas, which every slot's group binds (`VIS_BINDINGS.normals`).
    concatNrm: {},
    pageTable: {},
    visUniform: {},
    textures: { color: { views: [{}, {}, {}], pages: { buffer: {} } } },
    mapsSampler: {},
    zeroRows: {},
    gpuHiz: undefined,
    visSlotGroups: new Array(MAX_DRAW_SLOTS).fill(undefined),
    gpuBins: { indirectBuffer: {}, instanceBuffer: {}, slotOffsetBuffer: {} },
    presentClasses: createPresentClasses(),
  }
}
