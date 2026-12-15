/**
 * THE WORLD'S SLOT MODULES, in one table (`SLOT_MODULES`): those whose life is one over their gate on
 * the world's sessions (`SlotLife`, `createSlotLife`). The world's gates (`slotGates`), its slot lives
 * (`worldSlotLivesOf`) and the modules' names (`SlotModule`, `FilledModule`) are all made from it, so
 * a module left out of one, or a row named wrong, is refused by the types.
 */
import type { WorldModuleGates } from '../moduleGates.ts'
import type { PassSlotFamily } from '../../frame/slots/passSlot.ts'
import type { SlotGate } from './worldModules.ts'
import { createPathTracingGate } from '../../modules/pathTracing/world/engine.ts'
import { createVolumesGate } from '../../modules/volumes/world/engine.ts'
import { createDecalsGate } from '../../modules/decals/world/engine.ts'
import { createMarksGate } from '../../modules/marks/world/engine.ts'
import { createSubsurfaceGate } from '../../modules/subsurface/world/engine.ts'
import { createDeformationGate } from '../../modules/deformation/world/engine.ts'
import { createSampledLightsGate } from '../../modules/sampledLights/world/engine.ts'
import { createWaterGate } from '../../modules/water/world/engine.ts'
import { createAmbientOcclusionGate } from '../../modules/ambientOcclusion/world/engine.ts'
import { createHairGate } from '../../modules/hair/world/engine.ts'
import { createFogGate } from '../../modules/fog/world/engine.ts'
import { createTranslucentLightVolumeGate } from '../../modules/translucentLightVolume/world/engine.ts'
import { createCubeCapturesGate } from '../../modules/cubeCaptures/world/engine.ts'
import { createPlanarReflectionsGate } from '../../modules/planarReflections/world/engine.ts'
import { createSortedTranslucencyGate } from '../../modules/sortedTranslucency/world/engine.ts'
import { createReflectionsGate } from '../../modules/reflections/world/engine.ts'
import { createBounceGate } from '../../modules/bounce/world/engine.ts'
import { createShadowsGate } from '../../modules/shadows/world/engine.ts'
import { createSkyGate } from '../../modules/sky/world/engine.ts'
import { createLightProfilesGate } from '../../modules/lightProfiles/world/engine.ts'
import { createLightPatternsGate } from '../../modules/lightPatterns/world/engine.ts'
import { createAutoExposureGate } from '../../modules/autoExposure/world/engine.ts'
import { createDisplacementGate } from '../../modules/displacement/world/engine.ts'
import { createRectLightPicturesGate } from '../../modules/rectLightPictures/world/engine.ts'
import { createVirtualTexturesGate } from '../../modules/virtualTextures/world/engine.ts'
import { createBakedLightGate } from '../../modules/bakedLight/world/engine.ts'
import { createInstrumentsGate } from '../../modules/instruments/world/engine.ts'

/** A slot module's entry: its gate on the world's sessions, made at the module's own default
 *  (`gate`), and how a turn of it is told to the world's open session — the row of the renderer's
 *  pass slots it draws (`family`), whose code a stop gives back (`Engine.releasePassSlot`); or none,
 *  the renderer's own frame filling for it, the session following its word (`follow`,
 *  `Engine.followModule`). */
type SlotEntry = { readonly gate: () => SlotGate } & (
  { readonly family: PassSlotFamily } | { readonly follow: true }
)

/** Every slot module, in the order its life is made and told a session opened: those behind a row
 *  of the pass slots, the sky's code among them and the instruments' row the debug views', then
 *  those the renderer's own frame fills for — the light profiles, the light patterns, the rect
 *  light pictures, the virtual textures' streaming and the baked light. */
export const SLOT_MODULES = {
  pathTracing: { gate: createPathTracingGate, family: 'pathTracing' },
  volumes: { gate: createVolumesGate, family: 'volumes' },
  decals: { gate: createDecalsGate, family: 'decals' },
  marks: { gate: createMarksGate, family: 'marks' },
  subsurface: { gate: createSubsurfaceGate, family: 'subsurface' },
  sampledLights: { gate: createSampledLightsGate, family: 'sampledLights' },
  water: { gate: createWaterGate, family: 'water' },
  ambientOcclusion: { gate: createAmbientOcclusionGate, family: 'ambientOcclusion' },
  hair: { gate: createHairGate, family: 'hair' },
  fog: { gate: createFogGate, family: 'fog' },
  translucentLightVolume: {
    gate: createTranslucentLightVolumeGate,
    family: 'translucentLightVolume',
  },
  cubeCaptures: { gate: createCubeCapturesGate, family: 'cubeCaptures' },
  planarReflections: { gate: createPlanarReflectionsGate, family: 'planarReflections' },
  sortedTranslucency: { gate: createSortedTranslucencyGate, family: 'sortedTranslucency' },
  reflections: { gate: createReflectionsGate, family: 'reflections' },
  bounce: { gate: createBounceGate, family: 'bounce' },
  shadows: { gate: createShadowsGate, family: 'shadows' },
  sky: { gate: createSkyGate, family: 'sky' },
  autoExposure: { gate: createAutoExposureGate, family: 'autoExposure' },
  displacement: { gate: createDisplacementGate, family: 'displacement' },
  instruments: { gate: createInstrumentsGate, family: 'debugViews' },
  lightProfiles: { gate: createLightProfilesGate, follow: true },
  lightPatterns: { gate: createLightPatternsGate, follow: true },
  rectLightPictures: { gate: createRectLightPicturesGate, follow: true },
  virtualTextures: { gate: createVirtualTexturesGate, follow: true },
  bakedLight: { gate: createBakedLightGate, follow: true },
} as const satisfies Record<string, SlotEntry>

/** The modules whose life is one over their gate on the world's sessions (`SLOT_MODULES`). */
export type SlotModule = keyof typeof SLOT_MODULES

/** The slot modules the renderer's own frame fills for, which have no row of the pass slots: the
 *  session follows their word when told (`Engine.followModule`). */
export type FilledModule = {
  [K in SlotModule]: (typeof SLOT_MODULES)[K] extends { readonly follow: true } ? K : never
}[SlotModule]

/** The slot modules' names, in the table's order. */
export const SLOT_MODULE_NAMES = Object.keys(SLOT_MODULES) as readonly SlotModule[]

/** Whether `name` is a module the renderer's own frame fills for (`FilledModule`). */
const filled = (name: SlotModule): name is FilledModule => 'follow' in SLOT_MODULES[name]

/** The modules the renderer's own frame fills for, in the table's order. */
export const FILLED_MODULE_NAMES: readonly FilledModule[] = SLOT_MODULE_NAMES.filter(filled)

/** `A`, which the types hold to be one of `B`. */
type Within<A extends B, B> = A

/** The gates the sessions read (`WorldModuleGates`) but the effects', which says what each holds,
 *  and the terrain's blades, which the world's terrains hold (`WorldTerrains.blades`). */
type GateName = Exclude<keyof WorldModuleGates, 'effectsGate' | 'grassBladesGate'>

/** The gates the world makes: the deformation's and each slot module's, each one the sessions read. */
type MadeGate = Within<`${SlotModule}Gate` | 'deformationGate', GateName>

/** The world's gates, each a gate the sessions read — and each gate they read one the world makes —,
 *  each of the type the sessions read it as (the tyre marks' is the world's marks, `MarkStore`). */
type SlotGates = { [K in Within<GateName, MadeGate>]-?: NonNullable<WorldModuleGates[K]> }

/** Each module's word on the world's sessions but the effects' (`WorldModuleGates`), one for the
 *  world's life, held with its switches and handed by reference to every session it opens
 *  (`heldSwitches`), which reads it live; written in place by the module's life (`createSlotLife`,
 *  `createDeformationLife`). Each starts at its module's default (its `create…Gate`): on, but the
 *  path tracer's, the sampled lighting's and the sky's, off until their module starts. */
export const slotGates = (): SlotGates => {
  // Filled at once below, every name of the table: the types hold the table to the list, and each
  // entry's gate to the type its sessions read.
  const gates: Record<string, SlotGate> = { deformationGate: createDeformationGate() }
  for (const name of SLOT_MODULE_NAMES) gates[`${name}Gate`] = SLOT_MODULES[name].gate()
  return gates as SlotGates
}
