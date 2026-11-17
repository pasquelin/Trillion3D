// THE SKY'S CODE, the `sky` family (`session/host/families.ts`): the module's word followed — its
// sources set, the clouds' material, the sky light's cubes, the backdrop's picture
// (`applySkyToRuntime`, `skyCubemapsPending`, `skyStateOf`) —, the air's asks
// and the clouds' shadow maps encoded before the atmosphere, the sky light's capture after it
// (`requestSkyAir`, `encodeCloudShadow`, `encodeSkyCapture`), the view's clouds and their drift
// (`encodeClouds`, `cloudsMoved`), the backdrop in the sky pass
// (`backdropDrawOf`, `backdropInPass`, `drawSkyBackdrop`, `encodeSkyBackdrop`; whether one is shown,
// `skyBackdropWanted`, which the reflections' background reads), the captured scene
// due between two frames (`skySceneDue`), the sky meshes' capture drawn aside
// (`renderSkyMeshes`, `encodeSkyMeshFace`, `disposeSkyMeshes`), the sky light's field-sky
// occlusion (`encodeSkyOcclusion`) and its light traced by rays (`encodeSkyLightTraced`,
// `skyLightDiffuseTraced`, `skyLightTracedSettling`), which draw only where the code set a light —
// called where the renderer called
// them before they moved, through the door's reading of the family (`./engine.ts`, `skyCode`) —,
// and what it does over a session's life (`./life.ts`). What the lighting reads of the sky whatever
// the module says — the sky light's read side and stand-in, the clouds' read side for the blends —
// is no part of it: while this is absent no source is set, the image of a world whose sky module
// is off.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { followGivenSky, releaseSky, releaseViewSky } from './life.ts'

export { backdropInPass } from './backdrop/pass.ts'
export { encodeCloudShadow } from './clouds/encodeShadowMaps.ts'
export { cloudsMoved, encodeClouds, requestSkyAir } from './clouds/encodeViewClouds.ts'
export {
  applySkyToRuntime,
  skyCubemapsPending,
  skyCubesPending,
  skyStateOf,
} from './frame/encodeCloudsSky.ts'
export { encodeSkyMeshFace } from './frame/encodeSkyMeshFace.ts'
export { encodeSkyOcclusion } from './frame/encodeSkyOcclusion.ts'
export { disposeSkyMeshes, renderSkyMeshes } from './frame/encodeSkyMeshes.ts'
export {
  backdropDrawOf,
  drawSkyBackdrop,
  encodeSkyBackdrop,
  skyBackdropWanted,
} from './frame/skyBackdrop.ts'
export { encodeSkyCapture, skySceneDue } from './skyLight/encodeCapture.ts'
export {
  encodeSkyLightTraced,
  skyLightDiffuseTraced,
  skyLightTracedSettling,
} from './skyLightTraced/skyLightTracedFrame.ts'

export const passSlot: PassSlotCode = {
  // The word the session was given, taken in where the code arrived after it.
  ask: followGivenSky,
  // The module's stop: all the session holds of the sky.
  release: releaseSky,
  // A view parked or let go: its clouds and its ray-traced sky light.
  releaseView: releaseViewSky,
}
