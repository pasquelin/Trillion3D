import type { WorldModuleGates } from './moduleGates.ts'

/** Every word of `WorldModuleGates` named, absent or not: a word the list gains is refused by the
 *  types until `moduleGatesOf` copies it. */
type EveryModuleGate = { [K in keyof Required<WorldModuleGates>]: WorldModuleGates[K] }

/** The words `from` holds — a session's options — as its engine's context takes them
 *  (`optionContext`): each by reference, so the context reads the world's word live; none where no
 *  world opened the session. */
export const moduleGatesOf = (from: WorldModuleGates): EveryModuleGate => ({
  effectsGate: from.effectsGate,
  pathTracingGate: from.pathTracingGate,
  volumesGate: from.volumesGate,
  decalsGate: from.decalsGate,
  marksGate: from.marksGate,
  subsurfaceGate: from.subsurfaceGate,
  deformationGate: from.deformationGate,
  sampledLightsGate: from.sampledLightsGate,
  waterGate: from.waterGate,
  ambientOcclusionGate: from.ambientOcclusionGate,
  hairGate: from.hairGate,
  fogGate: from.fogGate,
  translucentLightVolumeGate: from.translucentLightVolumeGate,
  cubeCapturesGate: from.cubeCapturesGate,
  planarReflectionsGate: from.planarReflectionsGate,
  lightProfilesGate: from.lightProfilesGate,
  lightPatternsGate: from.lightPatternsGate,
  rectLightPicturesGate: from.rectLightPicturesGate,
  autoExposureGate: from.autoExposureGate,
  displacementGate: from.displacementGate,
  virtualTexturesGate: from.virtualTexturesGate,
  bakedLightGate: from.bakedLightGate,
  instrumentsGate: from.instrumentsGate,
  sortedTranslucencyGate: from.sortedTranslucencyGate,
  reflectionsGate: from.reflectionsGate,
  bounceGate: from.bounceGate,
  shadowsGate: from.shadowsGate,
  skyGate: from.skyGate,
})
