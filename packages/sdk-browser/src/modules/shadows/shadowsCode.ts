// THE SHADOWS' CODE, the `shadows` family (`session/host/families.ts`): the shadow maps — their plan,
// pool, marking, raster, projection, denoise, views and frame end —, the classic atlas and the field
// shadows, the capsule, contact, first-person, per-object and ray-traced shadows — called where the
// renderer called them before they moved, through the door's reading of the family (`./engine.ts`,
// `shadowsCode`): the maps' pipelines made by the preparation (`preparePagedShadowPipelines`,
// `prepareReservePagedShadowPipelines`), the frame's plan and the maps encoded among the lights
// (`planPagedShadowFrame`, `encodePagedShadowFrame`), the projection held for the pre-light step and the indirect
// body shadows before it (`encodeHeldPagedShadowProjection`, `encodeCapsuleIndirectFactors`), the sky
// light's body shadow over the occlusion (`capsuleSkyShadows`), the contact shadows' marches
// (`bendStages`, `bendSettingsOf`, `encodeBendContactShadow`), the transparents' and the water's
// layers drawn before the marking (`drawsFrontBeforeMarking`, `drawsWaterBeforeMarking`), the frame's
// end, an image submitted or dropped (`finishPagedShadowFrame`, `pagedShadowSubmitted`, `pagedShadowImageDropped`), the
// programs asked ahead (`askPerLightLights`, `startOnePassVariants`), the maps' raster compiled over
// a set of graph outputs made aside (`rastersCompiles`) and the maps' debug view
// (`encodePagedShadowVisualizeView`) —, the maps' programs a session asks after its first image and all a
// session holds given back at the module's stop (`./life.ts`) —, the water's and the strands' share of the suns' shadows — the
// water's sun projected and traced over its tiles (`waterSunLayer`, `encodeWaterSun`,
// `forwardFieldSun`, `encodeFieldWaterSun`) and their masks let go (`releaseFieldWaterMask`,
// `releaseWaterSunProjection`), the strands' masks (`pagedShadowHairMasks`) —; and what a view parked or disposed gives back, as the pass slots call
// it once the family arrived (`frame/slots/run.ts`). What the lighting reads of the shadows whatever
// they draw — the gates, the maps' settings, layouts and bytes, the masks' formats, the traces' and
// samples' texts, the casters' feed, the held state's releases — is the lighting's
// (`lighting/shadows/`, `lighting/bodyShadows/`, `lighting/contactShadow/`): while this is absent no
// light takes a shadow (`shadowlessLights`), the image of `shadowQuality: 0`.
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { askShadowPrograms, releaseShadows, releaseShadowsView } from './life.ts'

export { capsuleSkyShadows, encodeCapsuleIndirectFactors } from './bodyShadows/host.ts'
export { releaseFieldWaterMask } from './classic/fieldShadow/fieldShadowKit.ts'
export { encodeFieldWaterSun, forwardFieldSun } from './classic/fieldShadow/fieldShadowWater.ts'
export { bendSettingsOf, bendStages, encodeBendContactShadow } from './contactShadow/bendPass.ts'
export { encodePagedShadowVisualizeView } from './pagedShadow/debug/visualizeView.ts'
export { startOnePassVariants } from './pagedShadow/frame/onePassAhead.ts'
export { askPerLightLights } from './pagedShadow/frame/pagedShadowAskProjection.ts'
export { encodePagedShadowFrame } from './pagedShadow/frame/pagedShadowEncode.ts'
export {
  finishPagedShadowFrame,
  pagedShadowImageDropped,
  pagedShadowSubmitted,
} from './pagedShadow/frame/pagedShadowFrameEnd.ts'
export {
  drawsFrontBeforeMarking,
  drawsWaterBeforeMarking,
} from './pagedShadow/frame/pagedShadowFrontLayer.ts'
export { planPagedShadowFrame } from './pagedShadow/frame/pagedShadowPlan.ts'
export {
  prepareReservePagedShadowPipelines,
  preparePagedShadowPipelines,
  rastersCompiles,
} from './pagedShadow/frame/pagedShadowPipelines.ts'
export { encodeHeldPagedShadowProjection } from './pagedShadow/frame/pagedShadowProject.ts'
export { encodeWaterSun, waterSunLayer } from './pagedShadow/frame/pagedShadowWaterSun.ts'
export { pagedShadowHairMasks } from './pagedShadow/projection/hairProjectionPass.ts'
export { releaseWaterSunProjection } from './pagedShadow/projection/waterSunProjection.ts'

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
