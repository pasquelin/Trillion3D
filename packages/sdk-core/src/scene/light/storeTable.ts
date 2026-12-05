import { EngineError } from '../../contracts/cache.ts'
import { grownLength, resized } from '../../../../math/src/sequence/resized.ts'
import {
  LIGHT_PATTERN_BITS,
  LIGHT_PATTERN_SHIFT,
  LIGHT_PROFILE_BITS,
  LIGHT_PROFILE_SHIFT,
  LIGHT_UNDRAWN_SHIFT,
  SCENE_LIGHT_HEADER_FLOATS,
  type SceneLight,
  type SceneLightingView,
} from './contracts.ts'
import { type SceneEnvironment, validateSceneEnvironment } from '../core/environment.ts'
import { sameSceneLight } from './equal.ts'
import { sameSourceTexture } from './lightSourceTexture.ts'
import {
  LIGHT_FIELD,
  NO_RECT_ATLAS_SLOT,
  baseOf,
  kindWordOf,
  rectAtlasSlotAt,
  writeRectAtlasSlot,
  type RectAtlasSlot,
  writeContactGi,
  writeDrawRange,
  writeLightFields,
  DRAW_LANES,
  DRAW_STRENGTH,
  type LightLanes,
} from './fields.ts'
import { NO_LIGHT_RANGE_VIEW, type LightRangeView } from './drawRange.ts'
import { createSunBlocks } from './sunBlocks.ts'
import { validateSceneLight } from './validate.ts'
import { lightRecordOf } from './lightRecord.ts'
import { createLightKinds } from './kinds.ts'
import { NO_CONTACT_SHADOW_VIEW, type ContactShadowView } from './contactShadowView.ts'
import { NO_LIGHT_SHADOW_VIEW, type LightShadowView } from './shadowedBits.ts'
import { contactShadowOfLight, sameLightContactShadow } from './lightContactShadow.ts'
import { createLightRanks } from './lightRanks.ts'
import { profileLaneOf, profileSliceOf } from './lightProfile.ts'
import { createEnvironmentBlock, skyEnvironmentMoved } from './environmentBlock.ts'

/** What a light store holds: the packed table and its parts, the lights' records and the counters
 *  that tell a reader something changed. The functions below are its operations. */
export interface LightTable extends LightLanes {
  capacity: number
  packed: Float32Array<ArrayBuffer>
  /** The same buffer as words: the lanes that hold whole numbers (`LIGHT_FIELD.kind`) are written through it. */
  words: Uint32Array<ArrayBuffer>
  header: Uint32Array<ArrayBuffer>
  revision: Uint32Array<ArrayBuffer>
  /** The draw range of each light, `DRAW_LANES` floats a slot, the CPU's alone (`writeDrawRange`, `lightDrawn`). */
  draw: Float32Array<ArrayBuffer>
  readonly ids: string[]
  readonly indexOf: Map<string, number>
  readonly records: Map<string, SceneLight>
  readonly environment: ReturnType<typeof createEnvironmentBlock>
  readonly kinds: ReturnType<typeof createLightKinds>
  readonly ranks: ReturnType<typeof createLightRanks>
  suns: ReturnType<typeof createSunBlocks>
  view: SceneLightingView
  epoch: number
  /** Rises when a light is added or removed, which may move the slots: what a reader of one light's own revision
   *  follows besides it. */
  membersEpoch: number
  /** Whether the air shades the lights: on unless the quality settings turn the atmosphere off. */
  airOn: boolean
  /** The epoch's bumps that moved no light transport: a fog alone, a shadow slice alone. */
  notTransport: number
  /** The changes of what lights the whole scene and is no one light's: the environment, the air, the
   *  air's lights where it has none, the lighting view, a fold of the lights with the view's
   *  settings. */
  sceneWide: number
  /** The epoch's bumps that wrote nothing a capture of the sky reads (`publish`): a light the sky
   *  reads none of (`SunBlocks.reads`) added, changed, removed, or given a slice, a function, a
   *  profile or an atlas slot; an environment changed but for its fog and its air
   *  (`skyEnvironmentMoved`); the draw ranges folded with the view; the lighting view. */
  notSky: number
  /** How many lights wear a light pattern: the atlas plans nothing at 0. */
  wearing: number
  /** The view's contact shadow settings the lights' lanes are folded with (`writeContactShadow`). */
  readonly contactView: ContactShadowView
  /** Whether the view's dynamic shadows are on, which the lights' shadowed values are written under (`kindWordOf`). */
  readonly shadowView: LightShadowView
  /** The view's settings the lights' draw ranges are folded with (`writeDrawRange`). */
  readonly rangeView: LightRangeView
  /** Rises when a light that names a profile is added or removed, or a light's profile changes: what the profile
   *  atlas's sync (`modules/lightProfiles/profileSync.ts`) waits on, so that it scans the lights only then. */
  profileEpoch: number
  /** Rises when a rect that names a source texture is added or removed, or a rect's texture changes: what the rectangle atlas's
   *  sync (`modules/rectLightPictures/frame.ts`) waits on. */
  rectAtlasEpoch: number
}

/** Twice the room, content kept: N lights cost log N copies. */
function growTable(table: LightTable) {
  table.capacity = grownLength(table.capacity, 32)
  table.packed = resized(table.packed, baseOf(table.capacity))
  table.words = new Uint32Array(table.packed.buffer)
  table.header = new Uint32Array(table.packed.buffer, 0, SCENE_LIGHT_HEADER_FLOATS)
  table.revision = resized(table.revision, table.capacity)
  table.draw = resized(table.draw, table.capacity * DRAW_LANES)
}

/** A light's atlas slice lives in the buffer itself: it is not held twice. */
export const sliceOf = (table: LightTable, slot: number) =>
  table.packed[baseOf(slot) + LIGHT_FIELD.shadowSlice]

function writeSlice(table: LightTable, slot: number, slice: number) {
  table.packed[baseOf(slot) + LIGHT_FIELD.shadowSlice] = slice
}

/** A light's index in the light pattern table lives in its kind word, above the flags. */
export const lightPatternOf = (table: LightTable, slot: number) =>
  (table.words[baseOf(slot) + LIGHT_FIELD.kind] >>> LIGHT_PATTERN_SHIFT) % 2 ** LIGHT_PATTERN_BITS

/** Records whether the view draws the light of `slot` (`lightDrawn`), in the bit of its kind word that says it leaves it out: the
 *  view's decision, not the light's, so no epoch moves and no shadow page is staled. Whether the bit changed. */
export function assignDrawn(table: LightTable, slot: number, drawn: boolean) {
  const at = baseOf(slot) + LIGHT_FIELD.kind
  const word = table.words[at]
  if (((word >>> LIGHT_UNDRAWN_SHIFT) & 1) === (drawn ? 0 : 1)) return false
  table.words[at] = (word ^ (1 << LIGHT_UNDRAWN_SHIFT)) >>> 0
  return true
}

/** Records the share of its strength the view leaves the light of `slot` (`lightFade`, `drawFade`) in its strength lane, its whole strength
 *  (`DRAW_STRENGTH`) times `share`: the view's, not the light's, as its draw bit is. Whether the lane changed. */
export function assignFade(table: LightTable, slot: number, share: number) {
  const at = baseOf(slot) + LIGHT_FIELD.intensity
  const strength = Math.fround(table.draw[slot * DRAW_LANES + DRAW_STRENGTH] * share)
  if (table.packed[at] === strength) return false
  table.packed[at] = strength
  return true
}

/** The profile lane of a light's kind word: its profile's atlas slice plus one, 0 for none. */
const profileLaneAt = (table: LightTable, slot: number) =>
  (table.words[baseOf(slot) + LIGHT_FIELD.kind] >>> LIGHT_PROFILE_SHIFT) % 2 ** LIGHT_PROFILE_BITS

/** The atlas slice of a light's profile, held in its kind word; −1 for none. */
export const lightProfileSliceOf = (table: LightTable, slot: number) =>
  profileSliceOf(profileLaneAt(table, slot))

/** The slot of a rect's picture in the atlas, held in its lanes; the width 0 for none. */
export const rectAtlasSlotOf = (table: LightTable, slot: number) =>
  rectAtlasSlotAt(table.packed, baseOf(slot))

/** 1 where a light names a light pattern. */
const wears = (light: SceneLight | undefined) => (light?.lightPattern === undefined ? 0 : 1)

/** Writes a light's kind word again, with `index` for its light pattern's — a change of the index moves
 *  its shadowed value — and `lane` for its profile's; both default to the ones the slot holds. */
function writeKind(
  table: LightTable,
  slot: number,
  light: SceneLight,
  index = lightPatternOf(table, slot),
  lane = profileLaneAt(table, slot),
) {
  table.words[baseOf(slot) + LIGHT_FIELD.kind] = kindWordOf(light, table.shadowView, index, lane)
}

/** Fields declared by the host, and the light pattern index, profile lane and atlas slot the slot holds (`index`, `lane`, `atlas`). The shadow
 *  slice is not one: the scheduler sets it, and a write keeps it. */
function writeSlot(
  table: LightTable,
  slot: number,
  light: SceneLight,
  index = lightPatternOf(table, slot),
  lane = profileLaneAt(table, slot),
  atlas: RectAtlasSlot = rectAtlasSlotOf(table, slot),
) {
  writeLightFields(table, baseOf(slot), light, index, lane, atlas)
  writeDrawRange(table.draw, slot, light, table.rangeView)
}

/** Publishes a change of the lights: the epoch moves, and the change is counted apart (`notSky`)
 *  where it wrote nothing a capture of the sky reads (`sky` false). Every other bump of the epoch
 *  moves the sky's key (`skyInputsEpoch`): a change the writer does not prove foreign to the sky
 *  makes its cube again. */
function publish(table: LightTable, sky: boolean) {
  table.epoch++
  if (!sky) table.notSky++
}

/** Whether a capture of the sky reads the light of `slot` (`SunBlocks.reads`). */
const skyReadsSlot = (table: LightTable, slot: number) => table.suns.reads(table.ids[slot])

export function createLightTable(): LightTable {
  const contactView = { ...NO_CONTACT_SHADOW_VIEW }
  const shadowView = { ...NO_LIGHT_SHADOW_VIEW }
  const table: LightTable = {
    capacity: 0,
    packed: new Float32Array(0),
    words: new Uint32Array(0),
    header: new Uint32Array(0),
    revision: new Uint32Array(0),
    draw: new Float32Array(0),
    ids: [],
    indexOf: new Map<string, number>(),
    records: new Map<string, SceneLight>(),
    environment: createEnvironmentBlock(),
    kinds: createLightKinds(contactView, shadowView),
    ranks: createLightRanks(),
    suns: undefined as unknown as ReturnType<typeof createSunBlocks>,
    view: 'auto',
    epoch: 1,
    membersEpoch: 0,
    airOn: true,
    notTransport: 0,
    sceneWide: 0,
    notSky: 0,
    wearing: 0,
    contactView,
    shadowView,
    rangeView: { ...NO_LIGHT_RANGE_VIEW },
    profileEpoch: 0,
    rectAtlasEpoch: 0,
  }
  growTable(table)
  table.suns = createSunBlocks({
    ids: table.ids,
    records: table.records,
    indexOf: table.indexOf,
    rankOf: table.ranks.of,
    packed: () => table.packed,
    header: () => table.header,
    environment: () => table.environment.current,
    atmosphere: () => (table.airOn ? table.environment.current?.atmosphere : undefined),
    environmentPacked: table.environment.packed,
    write: (slot, light) => writeSlot(table, slot, light),
  })
  return table
}

/** Adds a light, and returns its slot. Its record is kept in the one shape of every light
 *  (`lightRecordOf`), as a changed light's is. */
export function addLight(table: LightTable, light: SceneLight) {
  const validated = lightRecordOf(validateSceneLight(light))
  if (table.indexOf.has(validated.id))
    throw new EngineError('DUPLICATE_SCENE_LIGHT', `light ${validated.id} already present`, {
      id: validated.id,
    })
  const slot = table.ids.length
  if (slot >= table.capacity) growTable(table)
  table.ids.push(validated.id)
  table.indexOf.set(validated.id, slot)
  table.records.set(validated.id, validated)
  table.wearing += wears(validated)
  if (validated.iesProfile !== undefined) table.profileEpoch++
  table.ranks.take(validated.id)
  table.kinds.tally(validated, 1)
  table.revision[slot]++
  if (validated.sourceTexture !== undefined) table.rectAtlasEpoch++
  writeSlot(table, slot, validated, 0, 0, NO_RECT_ATLAS_SLOT)
  // A new slot is zero in the buffer; without a slice, the published value is −1.
  writeSlice(table, slot, -1)
  table.header[0] = table.ids.length
  publish(table, table.suns.added(validated))
  table.membersEpoch++
  return slot
}

/**
 * A light whose contact shadow alone changed: its lanes are written again and the epoch published, as a
 * change of the view is (`setTableContactView`) — its revision stays, so no shadow page of its is staled.
 * The light transport moved only if its indirect lighting factor did.
 */
function setContactShadow(
  table: LightTable,
  slot: number,
  current: SceneLight,
  merged: SceneLight,
) {
  table.kinds.tally(current, -1)
  table.kinds.tally(merged, 1)
  table.records.set(merged.id, merged)
  writeContactGi(table.packed, baseOf(slot), merged, table.contactView)
  publish(table, table.suns.changed(current, merged))
  if (
    contactShadowOfLight(current).indirectLightingIntensity ===
    contactShadowOfLight(merged).indirectLightingIntensity
  )
    table.notTransport++
}

/** Changes a light; whether it changed. */
export function setLight(table: LightTable, id: string, patch: Partial<Omit<SceneLight, 'id'>>) {
  const slot = table.indexOf.get(id)
  const current = table.records.get(id)
  if (slot === undefined || !current)
    throw new EngineError('UNKNOWN_SCENE_LIGHT', `unknown light ${id}`, { id })
  const merged = lightRecordOf(validateSceneLight({ ...current, ...patch, id }))
  // A light reset identically is not a change: neither its revision nor the epoch
  // move, so the scheduler stales no shadow page and the held frame stays.
  if (sameSceneLight(current, merged)) {
    if (sameLightContactShadow(current, merged)) return false
    setContactShadow(table, slot, current, merged)
    return true
  }
  table.kinds.tally(current, -1)
  table.kinds.tally(merged, 1)
  table.records.set(id, merged)
  table.wearing += wears(merged) - wears(current)
  table.revision[slot]++
  // Another profile has no slice until the atlas gives it one.
  const renamed = merged.iesProfile !== current.iesProfile
  if (renamed) table.profileEpoch++
  // Another picture, or another share of it, has no slot until the atlas gives it one; nor has another kind of light, whose lanes
  // held something else.
  const retextured = !sameSourceTexture(merged, current)
  const reshaped = retextured || merged.kind !== current.kind
  if (retextured) table.rectAtlasEpoch++
  writeSlot(
    table,
    slot,
    merged,
    undefined,
    renamed ? 0 : undefined,
    reshaped ? NO_RECT_ATLAS_SLOT : undefined,
  )
  publish(table, table.suns.changed(current, merged))
  return true
}

/** Removes a light: the last one takes its slot. */
export function removeLight(table: LightTable, id: string) {
  const { ids, indexOf, records, revision } = table
  const slot = indexOf.get(id)
  if (slot === undefined)
    throw new EngineError('UNKNOWN_SCENE_LIGHT', `unknown light ${id}`, { id })
  const last = ids.length - 1
  if (slot !== last) {
    const movedId = ids[last]
    ids[slot] = movedId
    indexOf.set(movedId, slot)
    revision[slot] = revision[last] + 1
    writeSlot(
      table,
      slot,
      records.get(movedId)!,
      lightPatternOf(table, last),
      profileLaneAt(table, last),
      rectAtlasSlotOf(table, last),
    )
    writeSlice(table, slot, sliceOf(table, last))
  }
  const removed = records.get(id)!
  table.wearing -= wears(removed)
  if (removed.iesProfile !== undefined) table.profileEpoch++
  if (removed.sourceTexture !== undefined) table.rectAtlasEpoch++
  ids.length = last
  indexOf.delete(id)
  table.kinds.tally(removed, -1)
  records.delete(id)
  table.ranks.free(id)
  revision[last] = 0
  table.packed.fill(0, baseOf(last), baseOf(last + 1))
  table.draw.fill(0, last * DRAW_LANES, (last + 1) * DRAW_LANES)
  table.header[0] = ids.length
  publish(table, table.suns.removed(removed))
  table.membersEpoch++
}

/** Sets the environment; whether it changed. */
export function setTableEnvironment(table: LightTable, next: SceneEnvironment) {
  // Same rule as `setLight`: an exposure reset as-is does not stale the frame.
  const held = table.environment.current
  const change = table.environment.set(validateSceneEnvironment(next))
  if (change === 'same') return false
  if (change === 'untransported') table.notTransport++
  table.sceneWide++
  table.suns.environmentChanged()
  publish(table, skyEnvironmentMoved(held, table.environment.current!))
  return true
}

/** What lights the whole scene and is no one light's moved: the epoch with it (`sceneWide`). */
export function moveSceneWide(table: LightTable) {
  table.epoch++
  table.sceneWide++
}

/** Sets what the host asks to see; whether it changed. */
export function setTableView(table: LightTable, next: SceneLightingView) {
  if (table.view === next) return false
  table.view = next
  moveSceneWide(table)
  // No capture of the sky reads the lighting view (`skyInputsEpoch`).
  table.notSky++
  return true
}

/** Turns the air on or off for the lights. */
export function setTableAir(table: LightTable, on: boolean) {
  if (on === table.airOn) return
  table.airOn = on
  table.suns.environmentChanged()
  moveSceneWide(table)
}

/**
 * Folds the lights with the view's settings `view`, the fields `held` carries (the others of `view` are not the lights'): when any differs
 * from what the lights were folded with, `held` takes them, `rewrite` writes the lanes that depend on them again for every light, `after`
 * (the counts that depend on them) runs and the epoch is published, as a change of the air is (`setTableAir`); no light moved, no
 * shadow page is staled, and no light transport changed. A capture of the sky reads the fold where `gpu` says the lanes rewritten are
 * the GPU's and a light it reads is among them (`SunBlocks.reads`).
 */
function foldView<V extends object>(
  table: LightTable,
  held: V,
  view: V,
  gpu: boolean,
  rewrite: (slot: number, light: SceneLight) => void,
  after?: () => void,
) {
  const fields = Object.keys(held) as (keyof V)[]
  if (fields.every((field) => held[field] === view[field])) return
  for (const field of fields) held[field] = view[field]
  for (const [slot, id] of table.ids.entries()) rewrite(slot, table.records.get(id)!)
  after?.()
  publish(table, gpu && table.ids.some(table.suns.reads))
  table.notTransport++
  table.sceneWide++
}

/** Folds the lights' contact shadows with the view's settings (`writeContactShadow`): the contact lanes of every light are written again, and the
 *  lights that cast one of their own counted again. */
export function setTableContactView(table: LightTable, view: ContactShadowView) {
  foldView(
    table,
    table.contactView,
    view,
    true,
    (slot, light) => writeContactGi(table.packed, baseOf(slot), light, table.contactView),
    () => table.kinds.recountContacts(table.records.values()),
  )
}

/** Hands the lights the view's shadow settings (`LightShadowView`): when the dynamic shadows flipped, the kind word of every light is written
 *  again (its shadowed value, `kindWordOf`) and the lights that cast a contact shadow of their own are counted again. */
export function setTableShadowView(table: LightTable, view: LightShadowView) {
  foldView(
    table,
    table.shadowView,
    view,
    true,
    (slot, light) => writeKind(table, slot, light),
    () => table.kinds.recountContacts(table.records.values()),
  )
}

/** Folds the lights' draw ranges with the view's settings (`writeDrawRange`): the draw lanes of every light are written again, the CPU's
 *  alone. */
export function setTableRangeView(table: LightTable, view: LightRangeView) {
  foldView(table, table.rangeView, view, false, (slot, light) =>
    writeDrawRange(table.draw, slot, light, table.rangeView),
  )
}

/** Records the index of the light pattern table entry a light reads, 0 for none, in its kind
 *  word, as `assignSlice` does its slice: nothing else of the light moves. */
export function assignLightPattern(table: LightTable, slot: number, index: number) {
  if (lightPatternOf(table, slot) === index) return
  writeKind(table, slot, table.records.get(table.ids[slot])!, index)
  publish(table, skyReadsSlot(table, slot))
  table.notTransport++
}

/** Records the atlas slice of the profile a light names, −1 for none, in its kind word, as `assignLightPattern` does the
 *  index of its light pattern: nothing else of the light moves. */
export function assignLightProfile(table: LightTable, slot: number, slice: number) {
  if (lightProfileSliceOf(table, slot) === slice) return
  writeKind(table, slot, table.records.get(table.ids[slot])!, undefined, profileLaneOf(slice))
  publish(table, skyReadsSlot(table, slot))
  table.notTransport++
}

/** Records the atlas slice a light occupies, without touching the rest of its fields. The store
 *  revision only rises if the slice actually changed: otherwise nothing is pushed to the GPU.
 *  Light transport stays as it was (`transportEpoch`): what the maps hold moves the shadows'
 *  own version, never their addresses. */
export function assignSlice(table: LightTable, slot: number, slice: number) {
  if (sliceOf(table, slot) === slice) return
  writeSlice(table, slot, slice)
  publish(table, skyReadsSlot(table, slot))
  table.notTransport++
}

/** Records the slot of the picture a rect names in the atlas (`NO_RECT_ATLAS_SLOT` for none) in its lanes, as `assignLightProfile` does
 *  its profile's slice: nothing else of the light moves. */
export function assignRectAtlasSlot(table: LightTable, slot: number, atlas: RectAtlasSlot) {
  const held = rectAtlasSlotOf(table, slot)
  if (
    held.x === atlas.x &&
    held.y === atlas.y &&
    held.width === atlas.width &&
    held.height === atlas.height
  )
    return
  writeRectAtlasSlot(table.packed, baseOf(slot), atlas)
  publish(table, skyReadsSlot(table, slot))
  table.notTransport++
}
