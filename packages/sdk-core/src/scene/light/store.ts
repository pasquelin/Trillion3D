import {
  LIGHT_FLAG,
  LIGHT_KIND_SPAN,
  LIGHT_SETTINGS,
  LIGHT_UNDRAWN_SHIFT,
  type SceneLight,
  type SceneLightingView,
} from './contracts.ts'
import type { SceneEnvironment } from '../core/environment.ts'
import { castsContactShadow, type ContactShadowView } from './contactShadowView.ts'
import type { LightShadowView } from './shadowedBits.ts'
import type { LightRangeView } from './drawRange.ts'
import { LIGHT_FIELD, baseOf, type RectAtlasSlot } from './fields.ts'
import { createSunBlocks } from './sunBlocks.ts'
import { validateSceneLight } from './validate.ts'
import { joined } from '../../runtime/joined.ts'
import { createSimpleLights, type SimpleLights } from './simpleLights.ts'
import {
  contactsUnder,
  addLight,
  assignDrawn,
  assignFade,
  assignLightPattern,
  assignLightProfile,
  assignRectAtlasSlot,
  assignSlice,
  createLightTable,
  lightPatternOf,
  lightProfileSliceOf,
  rectAtlasSlotOf,
  removeLight,
  setLight,
  setTableContactView,
  setTableShadowView,
  setTableRangeView,
  sliceOf,
  type LightTable,
} from './storeTable.ts'
import { moveSceneWide, setTableAir, setTableEnvironment, setTableView } from './storeWide.ts'

/** The atmosphere's block as the GPU reads it, behind the environment's (`atmospherePack.ts`), and
 *  its version. */
const airReads = (air: ReturnType<typeof createSunBlocks>['air']) => ({
  atmospherePacked: air.packed,
  /** Bumped when the air changes: what its lookup tables are made from. */
  get atmosphereVersion() {
    return air.version
  },
})

/** The lights of a scene as the GPU reads them, packed and kept up to date. */
export type SceneLightStore = ReturnType<typeof createSceneLightStore>

/** The table's layout, slot by slot, as a reader sees it. */
function layoutReaders(table: LightTable) {
  return {
    settings: LIGHT_SETTINGS,
    /** Every light, packed for the GPU: a new array when the table grows. */
    get packed() {
      return table.packed
    },
    /** The environment's values packed for the GPU, read as they are. */
    environmentPacked: table.environment.packed,
    /** Each light's draw range, `DRAW_LANES` floats a slot (`DRAW_SHARE`, `DRAW_FARTHEST`): the CPU's alone, a new array when the table grows. */
    get draw() {
      return table.draw
    },
    /** Bumped on every change, per slot. */
    get revision() {
      return table.revision
    },
    /** Slots the table holds: the GPU light buffer is this long. */
    get capacity() {
      return table.capacity
    },
    /** The shadow atlas slice of the light in `slot`, read from the packed buffer. */
    sliceOf: (slot: number) => sliceOf(table, slot),
    /** The index of the light pattern the light in `slot` reads, 0 for none. */
    lightPatternOf: (slot: number) => lightPatternOf(table, slot),
    /** The atlas slice of a light's profile, held in its kind word; −1 for none. */
    lightProfileSliceOf: (slot: number) => lightProfileSliceOf(table, slot),
    /** Bumped when a light that names a profile is added or removed, or a light's profile changes: the profile atlas follows it. */
    get profileEpoch() {
      return table.profileEpoch
    },
    /** The slot of a rect's picture in the source texture atlas, in texels; the width 0 for none. */
    rectAtlasSlotOf: (slot: number) => rectAtlasSlotOf(table, slot),
    /** Bumped when a rect that names a source texture is added or removed, or a rect's texture changes: the rectangle atlas follows it. */
    get rectAtlasEpoch() {
      return table.rectAtlasEpoch
    },
    /** Lights that wear a light pattern material. */
    get lightPatternCount() {
      return table.wearing
    },
    /** A light's kind (`LIGHT_KIND`), read from the buffer as its slice is. */
    /** Whether the light in `slot` casts a shadow, read where its kind is. */
    castsShadowOf: (slot: number) =>
      (table.words[baseOf(slot) + LIGHT_FIELD.kind] & LIGHT_FLAG.castsShadow) !== 0,
    /** A light's kind. */
    kindOf: (slot: number) => table.words[baseOf(slot) + LIGHT_FIELD.kind] % LIGHT_KIND_SPAN,
    /** Whether the view last drawn draws the light of `slot`: the bit of its kind word it leaves a light out by clear (`assignDrawn`). */
    drawnOf: (slot: number) =>
      ((table.words[baseOf(slot) + LIGHT_FIELD.kind] >>> LIGHT_UNDRAWN_SHIFT) & 1) === 0,
  }
}

/** The table's lights and the counters a reader keys what it made of them by. */
function counterReaders(table: LightTable) {
  return {
    /** Each slot's light name. */
    ids: table.ids,
    /** How many lights. */
    get count() {
      return table.ids.length
    },
    /** Bumped when the set of lights changes. */
    get epoch() {
      return table.epoch
    },
    /** Bumped by a change of what lights the whole scene and is no one light's: the environment, the
     *  air, the air's lights where it has none, the lighting view, a fold of the lights with the
     *  view's settings — what a reader that follows each light by its own `revision` cannot see. */
    get sceneWideEpoch() {
      return table.sceneWide
    },
    /** Bumped when a light is added or removed, which may move the slots; a change of a light moves its own `revision` alone. */
    get membersEpoch() {
      return table.membersEpoch
    },
    /** Bumped with the epoch, except by a change of the fog alone or of a shadow slice alone: fog
     *  is a view-ray term and a slice where a light's maps are addressed, neither light transport,
     *  so what caches transported light (the bounce probes) keeps it. */
    get transportEpoch() {
      return table.epoch - table.notTransport
    },
    /** Bumped with the epoch, except by a change that writes nothing a capture of the sky reads:
     *  a light that is neither held for an index of the air nor the sun the fog scatters — a lamp —
     *  added, changed or removed, the last light taking its slot included, or given a slice, a
     *  function, a profile or an atlas slot; the environment's exposure, curve, sharpening,
     *  vignette or irradiance; the draw ranges folded with the view; the lighting view. Every
     *  change of a light the sky reads moves it, whichever field, its slice and the view's
     *  settings folded into its lanes, and so do the fog and the air: what keys a capture of the
     *  sky over its backdrop (`encodeSkyLight.ts`). */
    get skyInputsEpoch() {
      return table.epoch - table.notSky
    },
  }
}

/** The environment, the held lights and the view a reader asks about. */
function lightReaders(table: LightTable, simple: SimpleLights) {
  const { suns, records, indexOf, ids } = table
  const unlitAsked = () => table.view === 'unlit'
  return {
    /** Whether `light` casts a contact ray under the view's settings as last folded, in the store or
     *  not (`contacts` counts those in it). */
    castsContact: (light: SceneLight) =>
      castsContactShadow(light, table.contactView, table.shadowView),
    /** Whether a light of the store would cast a contact ray under `view` and `shadows`, settings not
     *  folded yet: the counted answer, no light walked, where they are the ones folded. */
    castsContactUnder: (view: ContactShadowView, shadows: LightShadowView) =>
      contactsUnder(table, view, shadows),
    /** The scene's environment. */
    get environment() {
      return table.environment.current
    },
    /** The light held for the air's light `index` (0 or 1): the brightest directional light that
     *  may light the air as that index; none where there is none. */
    atmosphereLight: (index: number) => suns.held(index),
    /** The slot of the directional light the forward readers take — of the highest
     *  `forwardShadingPriority`, then the greatest declared colour times intensity —, −1 without
     *  one (`forwardLight.ts`). */
    get forwardDirectionalSlot() {
      return suns.forwardSlot
    },
    /** View requested by the host, as-is: `auto` as long as it has asked for nothing. */
    get lightingView(): SceneLightingView {
      return table.view
    },
    /**
     * True when the host has asked the unlit view itself: the raw-albedo view whatever the scene holds. The one source of `unlit`.
     */
    get unlitAsked() {
      return unlitAsked()
    },
    /**
     * True when the image must come out as raw albedo, with no light. This is the default
     * behaviour as long as no light is declared: a scene without a source has nothing to light, and a
     * black image would help no geometry bench. As soon as a light exists, real lighting
     * takes over — unless the host has explicitly asked for the diagnostic view (`unlitAsked`).
     */
    get unlit() {
      return unlitAsked() || (table.view === 'auto' && ids.length === 0 && simple.count === 0)
    },
    /** The held record, the store's own: engines read it on the frame path and copy nothing.
     *  Not for the host — the public API hands out `cloneSceneLight` copies. */
    light: (id: string) => records.get(id),
    /** The slot of a light. */
    slotOf: (id: string) => indexOf.get(id) ?? -1,
  }
}

/** What the host and the view change of the table: its lights, its scene, the view's settings. */
function writers(table: LightTable, simple: SimpleLights) {
  return {
    /** Sets what the host asks to see; whether it changed. */
    setView: (next: SceneLightingView) => setTableView(table, next),
    /** Adds a light and returns its slot. */
    add: (light: SceneLight) => addLight(table, light),
    /** Changes the light `id` by the fields of `patch`. */
    set: (id: string, patch: Partial<Omit<SceneLight, 'id'>>) => setLight(table, id, patch),
    /** Gives the light of `light.id` this record whole, no member of its former one kept; refused,
     *  the former stays. */
    replace(light: SceneLight) {
      validateSceneLight(light)
      removeLight(table, light.id)
      addLight(table, light)
    },
    /** Removes the light `id`; the last light takes its slot. */
    remove: (id: string) => removeLight(table, id),
    /** Sets the scene's environment. */
    setEnvironment: (next: SceneEnvironment) => setTableEnvironment(table, next),
    /** Turns the air on or off for the lights (`atmosphereOn`, the quality settings): off, the scene's
     *  atmosphere tints no light and shows in no block, as if it were not set; the environment keeps
     *  it. */
    setAirOn: (on: boolean) => setTableAir(table, on),
    /** Whether the atmosphere's block holds the lights of the air where the scene has no atmosphere:
     *  the clouds light a medium by them, so a clouds part that draws there asks for them
     *  (`packAtmosphere`); off by default, the block of a scene with no atmosphere all zero. */
    setAirlessSuns(on: boolean) {
      if (table.suns.setAirless(on)) moveSceneWide(table)
    },
    /** Folds the lights' contact shadows with the view's settings: the lanes of every light are
     *  written again when they differ from the last fold (`setTableContactView`). */
    setContactShadowView(view: ContactShadowView) {
      setTableContactView(table, view)
      simple.fold()
    },
    /** Hands the lights the view's shadow settings: the kind words are written again when the dynamic shadows
     *  flipped (`setTableShadowView`). */
    setShadowView(view: LightShadowView) {
      setTableShadowView(table, view)
      simple.fold()
    },
    /** Folds the lights' draw ranges with the view's settings: the draw lanes of every light are written again
     *  when they differ from the last fold (`setTableRangeView`). */
    setRangeView: (view: LightRangeView) => setTableRangeView(table, view),
  }
}

/** What each part of the frame records in the lanes of a light's slot, changing nothing else of it. */
function slotWriters(table: LightTable) {
  return {
    /** Records whether the view draws the light of `slot` (`lightDrawn`) in its kind word, without a change of the lights: whether it
     *  changed (`assignDrawn`). */
    assignDrawn: (slot: number, drawn: boolean) => assignDrawn(table, slot, drawn),
    /** Records the share of its strength the view leaves a light (`lightFade`) in its strength lane, without a change of the lights: whether
     *  the lane changed (`assignFade`). */
    assignFade: (slot: number, share: number) => assignFade(table, slot, share),
    /** Records the light pattern the light in `slot` reads, 0 for none, changing nothing else. */
    assignLightPattern: (slot: number, index: number) => assignLightPattern(table, slot, index),
    /** Records the atlas slice of the profile the light in `slot` names (-1 for none). */
    assignLightProfile: (slot: number, slice: number) => assignLightProfile(table, slot, slice),
    /** Records the slot of the picture the rect in `slot` names in the atlas. */
    assignRectAtlasSlot: (slot: number, atlas: RectAtlasSlot) =>
      assignRectAtlasSlot(table, slot, atlas),
    /** Records the shadow atlas slice of the light in `slot`; its transport stays as it was. */
    assignSlice: (slot: number, slice: number) => assignSlice(table, slot, slice),
  }
}

/**
 * Scene lights, as many as the scene declares: `capacity` slots, doubled when full and
 * never shrunk. Adding, setting or removing a light writes its floats and bumps its `revision`,
 * which tells a reader it changed: nothing is rebuilt per frame. The shadow scheduler reads the
 * light's shape itself, so an intensity or colour change stales no shadow page.
 */
export function createSceneLightStore() {
  const table = createLightTable()
  const simple = createSimpleLights(table)
  return joined(
    layoutReaders(table),
    counterReaders(table),
    lightReaders(table, simple),
    {
      /** The simple lights of the image, handed to the GPU after the store's own (`simpleLights.ts`). */
      simple,
      /** Replaces the image's simple lights (`BasicLightEntry`). */
      setSimpleLights: simple.set,
    },
    writers(table, simple),
    slotWriters(table),
    table.kinds.counts,
    airReads(table.suns.air),
  )
}
