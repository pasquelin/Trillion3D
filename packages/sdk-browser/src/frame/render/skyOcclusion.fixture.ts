// The parts of a runtime the sky occlusion's gate reads (`encodeSkyOcclusion.ts`), for its tests.

/** A runtime whose gate holds: the main view lit, a movable sky light that casts over a scene with
 *  distance-field objects, no bounce; the frame's depth pyramid `depth` and its surfaces' views
 *  `views`, its depth drawn or not (`depthDrawn`). */
export function gateHolds(depth: object = {}, views: object[] = [{}, {}], depthDrawn = false) {
  const main = { overrides: { lighting: true, skyLighting: true } }
  return {
    bounce: { wanted: false },
    views: { active: main, main },
    run: { diagnostic: 'beauty', depthDrawn },
    context: {},
    lights: { store: { unlit: false } },
    distanceFields: {
      scene: { meshes: { count: 1, generation: 0 } },
      skyLight: { light: { mobility: 'movable', castShadows: true } },
      occlusion: { read: undefined as unknown },
    },
    vis: { gpuHiz: { depth: () => depth } },
    gpu: { device: { label: 'device' }, surfaces: { views: () => views } },
  }
}
