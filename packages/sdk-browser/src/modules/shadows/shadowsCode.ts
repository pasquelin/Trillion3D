// THE SHADOWS' CODE, the `shadows` family (`session/host/families.ts`): the shadow maps — their plan,
// pool, marking, raster, projection, denoise, views and frame end —, the classic atlas and the field
// shadows, the capsule, contact, first-person, per-object and ray-traced shadows — called where the
// renderer called them before they moved, through the door's reading of the family (`./engine.ts`,
// `shadowsCode`): the maps' pipelines made by the preparation (`prepareVsmPipelines`,
// `prepareReserveVsmPipelines`), the frame's plan and the maps encoded among the lights
// (`planVsmFrame`, `encodeVsmFrame`), the projection held for the pre-light step and the indirect
// capsule shadows before it (`encodeHeldVsmProjection`, `encodeCapsuleIndirectFactors`), the sky
// light's capsule shadow over the occlusion (`capsuleSkyShadows`) and its light directions' programs
// over the baked lightmap (`capsulePrograms`), the contact shadows' marches
// (`bendStages`, `bendSettingsOf`, `encodeBendContactShadow`), the transparents' and the water's
// layers drawn before the marking (`drawsFrontBeforeMarking`, `drawsWaterBeforeMarking`), the frame's
// end, an image submitted or dropped (`finishVsmFrame`, `vsmSubmitted`, `vsmImageDropped`), the
// programs asked ahead (`askPerLightLights`, `startOnePassVariants`) and the maps' debug view
// (`encodeVsmVisualizeView`) —, the maps' programs a session asks after its first image and all a
// session holds given back at the module's stop (`./life.ts`) —, the water's and the strands' share of the suns' shadows — the
// water's sun projected and traced over its tiles (`waterSunLayer`, `encodeWaterSun`,
// `forwardFieldSun`, `encodeFieldWaterSun`) and their masks let go (`releaseFieldWaterMask`,
// `releaseWaterSunProjection`), the strands' masks (`vsmHairMasks`) —; and what a view parked or disposed gives back, as the pass slots call
// it once the family arrived (`frame/slots/run.ts`). What the lighting reads of the shadows whatever
// they draw — the gates, the maps' settings, layouts and bytes, the masks' formats, the traces' and
// samples' texts, the casters' feed, the held state's releases — is the lighting's
// (`lighting/shadows/`, `lighting/capsuleShadows/`, `lighting/contactShadow/`): while this is absent no
// light takes a shadow (`shadowlessLights`), the image of `shadowQuality: 0`.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askShadowPrograms, releaseShadows, releaseShadowsView } from './life.ts'

export { capsuleSkyShadows, encodeCapsuleIndirectFactors } from './capsuleShadows/host.ts'
export { capsulePrograms } from './capsuleShadows/pipelines.ts'
export { releaseFieldWaterMask } from './classic/fieldShadow/fieldShadowKit.ts'
export { encodeFieldWaterSun, forwardFieldSun } from './classic/fieldShadow/fieldShadowWater.ts'
export { bendSettingsOf, bendStages, encodeBendContactShadow } from './contactShadow/bendPass.ts'
export { encodeVsmVisualizeView } from './vsm/debug/visualizeView.ts'
export { startOnePassVariants } from './vsm/frame/onePassAhead.ts'
export { askPerLightLights } from './vsm/frame/vsmAskProjection.ts'
export { encodeVsmFrame } from './vsm/frame/vsmEncode.ts'
export { finishVsmFrame, vsmImageDropped, vsmSubmitted } from './vsm/frame/vsmFrameEnd.ts'
export { drawsFrontBeforeMarking, drawsWaterBeforeMarking } from './vsm/frame/vsmFrontLayer.ts'
export {
  planVsmFrame,
  prepareReserveVsmPipelines,
  prepareVsmPipelines,
} from './vsm/frame/vsmPlan.ts'
export { encodeHeldVsmProjection } from './vsm/frame/vsmProject.ts'
export { encodeWaterSun, waterSunLayer } from './vsm/frame/vsmWaterSun.ts'
export { vsmHairMasks } from './vsm/projection/hairProjectionPass.ts'
export { releaseWaterSunProjection } from './vsm/projection/waterSunProjection.ts'

export const passSlot: PassSlotCode = {
  // The maps' programs of a session that wants them after its first image, so its shadows swap in
  // once they landed.
  ask: askShadowPrograms,
  // A view parked or disposed: the ray-traced local shadows', the first-person shadow's, the field
  // shadows' and the per-object shadows' share of it, retired where an image may still name it.
  releaseView: releaseShadowsView,
  // The module's stop: all the session holds of the shadows, whatever the settings keep.
  release: releaseShadows,
}
