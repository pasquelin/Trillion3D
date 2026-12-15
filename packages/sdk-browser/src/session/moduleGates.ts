// The world's words on its modules a session reads (`WorldModuleGates`): each module's gate, which
// the world holds and its life turns, read live by the frame and by the code it asks. One list,
// which the session's options (`./options.ts`, `MeasuredWorldOptions`) and its context
// (`./engine/types.ts`, `EngineContext`) both take, and one copy from the first into the second
// (`moduleGatesOf`), which the types hold to every word of the list.
import type { EffectsGate } from '../modules/effects/world/engine.ts'
import type { MarkStore } from '../../../sdk-core/src/modules/marks/ring/engine.ts'
import type { SlotGate } from './world/worldModules.ts'
import type { GrassBladesStore } from '../modules/terrain/grass/engine.ts'

/** Each module's word on the world's sessions, absent in a measurement's session, which draws as
 *  if every module ran. */
export interface WorldModuleGates {
  /** The effects module's word on the world's chain (`EffectsGate`), read live by the frame and by
   *  the families it waits for: absent, every kind draws and a chain with a pass asks the effects'
   *  code. */
  effectsGate?: EffectsGate
  /** The path tracing module's word on the world's views (`SlotGate`), read live: absent,
   *  the session's own `pathTracing` setting decides (a measurement's session). */
  pathTracingGate?: SlotGate
  /** The volumes module's word on the world's density volumes (`SlotGate`), read live by
   *  the frame and by the code it asks: absent, they draw (a measurement's session). */
  volumesGate?: SlotGate
  /** The decals module's word on the scene's decals (`SlotGate`), read live by the frame and by
   *  the code it asks: absent, they draw (a measurement's session). */
  decalsGate?: SlotGate
  /** The tyre marks module's word on the world's marks — the world's marks themselves
   *  (`MarkStore`, a `SlotGate`) —, read live by the frame and by the code it asks: absent, no
   *  mark is drawn (a measurement's session, whose world laid none). */
  marksGate?: MarkStore
  /** The subsurface module's word on the world's images (`SlotGate`), read live by the frame
   *  and by the code it asks: absent, they scatter (a measurement's session). */
  subsurfaceGate?: SlotGate
  /** The deformation module's word on the world's sessions (`SlotGate`), read as each is prepared
   *  and as a source joins it, and followed when the world tells it: absent, its models deform (a
   *  measurement's session). */
  deformationGate?: SlotGate
  /** The sampled lights module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: absent, the session's own `sampledLights` setting says (a
   *  measurement's session). */
  sampledLightsGate?: SlotGate
  /** The water module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no water whatever the settings say; on or absent (a measurement's
   *  session), the session's own `thinWater` setting says. */
  waterGate?: SlotGate
  /** The ambient occlusion module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no occlusion whatever the settings say; on or absent (a
   *  measurement's session), the session's own `ambientOcclusion…` settings say. */
  ambientOcclusionGate?: SlotGate
  /** The hair module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no strand whatever the settings say; on or absent (a measurement's
   *  session), the session's own `hairStrands` setting says. */
  hairGate?: SlotGate
  /** The fog module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, no fog volume nor fog sphere whatever the settings say; on or absent
   *  (a measurement's session), the session's own settings and the scene's fog say. */
  fogGate?: SlotGate
  /** The translucent light volume module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no translucent light volume whatever the settings say;
   *  on or absent (a measurement's session), the session's own `translucentLightVolume` setting says. */
  translucentLightVolumeGate?: SlotGate
  /** The cube captures module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no cube capture made whatever the settings say; on
   *  or absent (a measurement's session), the session's own `cubeCaptures` setting says. */
  cubeCapturesGate?: SlotGate
  /** The planar reflections module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no mirrored view drawn nor laid; on or absent (a
   *  measurement's session), the scene's planar reflections are drawn. */
  planarReflectionsGate?: SlotGate
  /** The light profiles module's word on the world's images (`SlotGate`), read live by the frame:
   *  off, every lamp shines as one with no profile; on or absent (a measurement's session), the
   *  lamps wear the profiles they name. */
  lightProfilesGate?: SlotGate
  /** The light patterns module's word on the world's images (`SlotGate`), read live by the frame:
   *  off, every lamp shines as one that wears none; on or absent (a measurement's session), the
   *  lamps wear the light patterns they name. */
  lightPatternsGate?: SlotGate
  /** The rect light pictures module's word on the world's images (`SlotGate`), read live by the
   *  frame: off, every rectangle light shines as one that names no picture; on or absent (a
   *  measurement's session), the rectangles wear the pictures the host registered. */
  rectLightPicturesGate?: SlotGate
  /** The automatic exposure module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, an automatic exposure is held as the manual method holds
   *  it, nothing measured; on or absent (a measurement's session), the scene's exposure and the
   *  session's own `exposureMethod` say. */
  autoExposureGate?: SlotGate
  /** The displacement module's word on the world's images (`SlotGate`), read live by the frame and
   *  by the code it asks: off, the displaced surfaces are drawn flat; on or absent (a measurement's
   *  session), the session's own `tessellation` setting and its scene say. */
  displacementGate?: SlotGate
  /** The virtual textures module's word on the world's images (`SlotGate`), read live by the
   *  frame and the seat on the texture pages: off, nothing is streamed, every texture drawn from what
   *  its pages hold; on or absent (a measurement's session), the tiles the images name stream. */
  virtualTexturesGate?: SlotGate
  /** The baked light module's word on the world's images (`SlotGate`), read live by the frame and
   *  by the session's opening: off, the cache's lightmap is neither read nor made; on or absent (a
   *  measurement's session), the session's own `bakedLightVolume` setting says. */
  bakedLightGate?: SlotGate
  /** The instruments module's word on the world's images (`SlotGate`), read live by the debug
   *  views' row and code and the read sides that work for them: off, no debug view is drawn over the
   *  image nor its code fetched; on or absent (a measurement's session), the diagnostic mode and the
   *  debug settings say. */
  instrumentsGate?: SlotGate
  /** The sorted translucency module's word on the world's images (`SlotGate`), read live by the
   *  frame and by the code it asks: off, no layer sorted whatever the settings say; on or absent (a
   *  measurement's session), the session's own `sortedTranslucentPixels` setting says. */
  sortedTranslucencyGate?: SlotGate
  /** The traced reflections module's word on the world's images (`SlotGate`), read live by the
   *  reflections' settings and the frame and by the code it asks: off, the settings resolve as
   *  `reflectionQuality: 'off'` and nothing is traced, the see-through surfaces drawn by the raster;
   *  on or absent (a measurement's session), the session's own `reflectionQuality` setting says. */
  reflectionsGate?: SlotGate
  /** The bounce module's word on the world's images (`SlotGate`), read live by the session's word
   *  on the bounce, the frame and by the code it asks: off, the image is the one `bounce: false`
   *  draws and nothing of the bounce is held; on or absent (a measurement's session), the session's
   *  own `bounce` switch and view probes' settings say. */
  bounceGate?: SlotGate
  /** The shadows module's word on the world's images (`SlotGate`), read live by the shadows' gate
   *  (`shadowsWanted`), the frame and by the code it asks: off, no light takes a shadow — the image
   *  `shadowQuality: 0` draws — and nothing of the shadows is held; on or absent (a measurement's
   *  session), the session's own `shadowQuality` setting says. */
  shadowsGate?: SlotGate
  /** The sky module's word on the world's images (`SlotGate`), read live by the frame and by the
   *  code it asks: off, nothing of the sky's code is fetched, followed nor held — the image of a
   *  world whose sky module is off —; on or absent (a measurement's session), the sky the session is
   *  given (`Engine.applySky`) is drawn. */
  skyGate?: SlotGate
  /** The terrain module's word on the world's blades — the blades themselves (`GrassBladesStore`,
   *  a `SlotGate` its terrains write, no slot module's) —, read live by the frame and by the code
   *  it asks: absent, no blade is drawn (a measurement's session, whose world grows none). */
  grassBladesGate?: GrassBladesStore
}

/** Whether the module of `gate` runs for a session: its world's word, read live — on where no world
 *  opened the session, which holds no gate (a measurement's). The one reading of a slot module's
 *  word, which each module's own reader names its gate to. Allocation-free. */
export const slotGateRuns = (gate: SlotGate | undefined) => gate?.drawn !== false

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
  grassBladesGate: from.grassBladesGate,
})
