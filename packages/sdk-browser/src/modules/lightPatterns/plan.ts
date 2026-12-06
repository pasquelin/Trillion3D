import {
  LIGHT_PATTERN_ENTRIES,
  type SceneLight,
} from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { lightPatternMaterialsVersion } from '../../../../sdk-core/src/world/material/lightPatternMaterial.ts'
import { writeDefaultEntry, writeEntry } from '../../lighting/lightPattern/entries.ts'
import { ENTRY_STEP, tableRows } from '../../lighting/lightPattern/layout.ts'
import { alignUp } from '../../../../math/src/scalar/integers.ts'
import { sameValues } from '../../../../math/src/matrix/matrixElements.ts'

/** The atlas's shape: slots a side, a slot's texels a side, and the texture's side. */
export interface AtlasShape {
  readonly edge: number
  readonly slot: number
  readonly side: number
}

/** One material's slot in the atlas: its cell in the grid of slots, by rank, and its place there. A material keeps its cell from
 *  plan to plan while it stays in the plan: a light coming nearer than another never moves the slots. */
interface AtlasSlot {
  readonly material: Material
  readonly cell: number
  readonly x: number
  readonly y: number
}

/** The plan of an image's light patterns: the atlas's slots, each light's entry in the table (0 for
 *  none), and the table. */
export interface LightPatternPlan {
  /** By cell, those the plan holds. */
  readonly slots: readonly AtlasSlot[]
  /** By the store's slot: the entry the light reads. */
  readonly entryOf: readonly number[]
  /** The table's floats, its entries a multiple of `ENTRY_STEP`, padded to whole rows of the atlas: another table where its floats
   *  moved, never written once handed. */
  readonly table: Float32Array<ArrayBuffer>
  /** The rows of the atlas the table takes. */
  readonly rows: number
  /** How many lights a limit left without their light pattern this image. */
  readonly skipped: number
  /** Moves each time a light's entry or a material's slot moved: what reads the lights the plan holds reads them again. */
  readonly version: number
}

/** A light that wears a light pattern, with the material it wears and its slot in the store, which is its rank in the light buffer. */
export interface WearingLight {
  readonly slot: number
  readonly light: SceneLight
  readonly material: Material
}

/** What a walk of the lights that wear a light pattern reads of the store. */
type WornStore = Pick<SceneLightStore, 'count' | 'ids' | 'light' | 'lightPatternCount'>

/** A walk of the lights that wear a light pattern (`nextWearing`), refilled in place: the light met, its material and its slot, and
 *  how many lights wearing one are left to meet. It holds no light once the walk ends. */
export interface WearingWalk {
  slot: number
  left: number
  light: SceneLight | undefined
  material: Material | undefined
}

export const createWearingWalk = (): WearingWalk => ({
  slot: -1,
  left: 0,
  light: undefined,
  material: undefined,
})

/** `walk` set at the start of the lights of `store`. */
export function startWearing(walk: WearingWalk, store: WornStore) {
  walk.slot = -1
  walk.left = store.lightPatternCount
  return walk
}

/** `walk` let go of the light and the material it met: a walk left by a throw holds neither past its caller. */
export function stopWearing(walk: WearingWalk) {
  walk.light = walk.material = undefined
}

/** Moves `walk` to the next light of `store` that wears a light pattern material that exists (`materialOf`), in slot order: it stops
 *  with the last of them (`SceneLightStore.lightPatternCount` says how many there are). Whether one was met. */
export function nextWearing(
  walk: WearingWalk,
  store: WornStore,
  materialOf: (id: string) => Material | undefined,
): walk is WearingWalk & WearingLight {
  let { slot, left } = walk
  while (++slot < store.count && left > 0) {
    const light = store.light(store.ids[slot])
    if (light?.lightPattern === undefined) continue
    left--
    const material = materialOf(light.lightPattern)
    if (!material) continue
    walk.slot = slot
    walk.left = left
    walk.light = light
    walk.material = material
    return true
  }
  walk.slot = slot
  walk.left = left
  stopWearing(walk)
  return false
}

/** The lights of `store` that wear a light pattern material that exists (`nextWearing`), in slot order. */
export function* lightsWearing(
  store: WornStore,
  materialOf: (id: string) => Material | undefined,
): Generator<WearingLight> {
  const walk = startWearing(createWearingWalk(), store)
  while (nextWearing(walk, store, materialOf))
    yield { slot: walk.slot, light: walk.light, material: walk.material }
}

/** What the planner reads of the store. */
type PlannedStore = WornStore & Pick<SceneLightStore, 'epoch' | 'assignLightPattern'>

/** A light that wears a light pattern this image: its slot in the store, its record, its material, its squared distance from the
 *  eye (a sun's is 0: it is everywhere), and whether the plan gives it an entry. Kept by the store's slot while it wears one. */
type Wearer = {
  readonly slot: number
  light: SceneLight
  material: Material
  far: number
  granted: boolean
  /** The walk that last met it (`LightPatternPlanner.walk`). */
  met: number
}

/** What the planner keeps of a material the lights wear: its cell (−1 for none), and the walks that last met it and gave it a cell. */
type Held = { cell: number; met: number; picked: number }

/** A plan as the planner fills it in place. */
type FilledPlan = {
  -readonly [K in keyof LightPatternPlan]: K extends 'slots'
    ? { -readonly [F in keyof AtlasSlot]: AtlasSlot[F] }[]
    : K extends 'entryOf'
      ? number[]
      : LightPatternPlan[K]
}

/** What the plan was last made from, its records kept and refilled in place, and the plan itself: one a frame of the light patterns. */
export interface LightPatternPlanner {
  readonly plan: LightPatternPlan
}

interface Planner extends LightPatternPlanner {
  readonly plan: FilledPlan
  /** The table the next plan is written into, swapped with the plan's where its floats moved. */
  spare: Float32Array<ArrayBuffer>
  /** The count of walks of the store, the current one's. */
  walk: number
  /** The lights met, by the store's slot. */
  readonly bySlot: (Wearer | undefined)[]
  /** The lights met, nearest first where a limit sorts them: the order of the image before, sorted again. */
  readonly order: Wearer[]
  /** The materials the lights met wear, with their cells. */
  readonly held: Map<Material, Held>
  /** The material of each cell, by rank: refilled by each plan. */
  readonly cells: (Material | undefined)[]
  /** The store's epoch, the version of the materials (`lightPatternMaterialsVersion`) and the settings the plan was made at, −1
   *  for none; whether a limit left a light out. */
  epoch: number
  materials: number
  edge: number
  slotSize: number
  maxLights: number
  fog: boolean
  limited: boolean
}

export function createLightPatternPlanner(): LightPatternPlanner {
  const planner: Planner = {
    plan: { slots: [], entryOf: [], table: new Float32Array(0), rows: 0, skipped: 0, version: 0 },
    spare: new Float32Array(0),
    walk: 0,
    bySlot: [],
    order: [],
    held: new Map(),
    cells: [],
    epoch: -1,
    materials: -1,
    edge: -1,
    slotSize: -1,
    maxLights: 0,
    fog: false,
    limited: false,
  }
  return planner
}

/** The plan forgotten, its lights given no entry by the caller (the atlas is not made): the next plan writes every light's entry. */
export function forgetLightPatternPlan(planner: LightPatternPlanner) {
  const kept = planner as Planner
  kept.plan.entryOf.length = 0
  kept.epoch = -1
}

/** The walk of the lights `walkWearers` refills. */
const wearers = createWearingWalk()

/** Walks the lights of `store` that wear a light pattern material that exists (`nextWearing`): each met is kept by its slot, its
 *  distance from `eye` written, and listed in `order` where it was not; those no more met leave both. */
function walkWearers(
  planner: Planner,
  store: PlannedStore,
  eye: ArrayLike<number>,
  materialOf: (id: string) => Material | undefined,
) {
  const walk = ++planner.walk
  const { bySlot, order } = planner
  const step = startWearing(wearers, store)
  try {
    while (nextWearing(step, store, materialOf)) {
      const { slot, light, material } = step
      let wearer = bySlot[slot]
      if (!wearer) {
        wearer = bySlot[slot] = { slot, light, material, far: 0, granted: false, met: 0 }
        order.push(wearer)
      }
      wearer.light = light
      wearer.material = material
      wearer.met = walk
      const at = light.position
      wearer.far = at ? (at[0] - eye[0]) ** 2 + (at[1] - eye[1]) ** 2 + (at[2] - eye[2]) ** 2 : 0
    }
  } finally {
    stopWearing(step)
  }
  let kept = 0
  for (let at = 0; at < order.length; at++) {
    const wearer = order[at]!
    if (wearer.met === walk) order[kept++] = wearer
    else bySlot[wearer.slot] = undefined
  }
  order.length = kept
  if (bySlot.length > store.count) bySlot.length = store.count
}

/** Sorts `order` nearest first, in place: the order of the image before, which a moving eye leaves almost sorted. */
function sortNearestFirst(order: Wearer[]) {
  for (let at = 1; at < order.length; at++) {
    const wearer = order[at]!
    let to = at
    while (to > 0 && order[to - 1]!.far > wearer.far) {
      order[to] = order[to - 1]!
      to--
    }
    order[to] = wearer
  }
}

/** How many materials the lights met wear between them, each kept (`held`) as met by this walk. */
function countMaterials(planner: Planner) {
  const { order, held, walk } = planner
  let distinct = 0
  for (let at = 0; at < order.length; at++) {
    const { material } = order[at]!
    let kept = held.get(material)
    if (!kept) held.set(material, (kept = { cell: -1, met: 0, picked: 0 }))
    if (kept.met !== walk) {
      kept.met = walk
      distinct++
    }
  }
  return distinct
}

/** Gives the lights met their entries in `order`'s order: a light gets one while the entries allowed last, and while its material
 *  holds a cell or one is left. Writes how many a limit left out into the plan; returns how many got one. */
function grant(planner: Planner, allowed: number, cells: number) {
  const { order, held, walk } = planner
  let granted = 0,
    picked = 0,
    skipped = 0
  for (let at = 0; at < order.length; at++) {
    const wearer = order[at]!
    wearer.granted = false
    if (granted + 1 >= allowed) {
      skipped++
      continue
    }
    const kept = held.get(wearer.material)!
    if (kept.picked !== walk) {
      if (picked >= cells) {
        skipped++
        continue
      }
      kept.picked = walk
      picked++
    }
    wearer.granted = true
    granted++
  }
  planner.plan.skipped = skipped
  return granted
}

/** A material kept: dropped where this walk did not meet it; its cell kept where it was given one and stands in the grid, else
 *  given back. */
function placeHeld(this: Planner, kept: Held, material: Material) {
  const { cells, held, walk } = this
  if (kept.met !== walk) held.delete(material)
  else if (kept.picked !== walk || kept.cell >= cells.length) kept.cell = -1
  else if (kept.cell >= 0) cells[kept.cell] = material
}

/** The cell searched from by `placeNew`. */
let free = 0

/** A material given a cell this walk that had none: the first free. */
function placeNew(this: Planner, kept: Held, material: Material) {
  if (kept.picked !== this.walk || kept.cell >= 0) return
  const { cells } = this
  while (cells[free] !== undefined) free++
  cells[free] = material
  kept.cell = free
}

/** The cells of the materials given one, `room` of them: a material keeps its cell, a new one
 *  takes the first free. The planner is the callbacks' `this`, so no module record holds it past
 *  the call. */
function placeCells(planner: Planner, room: number) {
  const { cells, held } = planner
  cells.length = room
  cells.fill(undefined)
  held.forEach(placeHeld, planner)
  free = 0
  held.forEach(placeNew, planner)
}

/** The plan's slots written from the cells, in their order, in place; whether one moved. */
function writeSlots(planner: Planner, edge: number) {
  const { cells, plan } = planner
  const { slots } = plan
  let count = 0,
    moved = false
  for (let cell = 0; cell < cells.length; cell++) {
    const material = cells[cell]
    if (!material) continue
    const x = cell % edge,
      y = Math.floor(cell / edge)
    const slot = slots[count++]
    if (!slot) {
      slots.push({ material, cell, x, y })
      moved = true
    } else if (slot.material !== material || slot.cell !== cell || slot.x !== x || slot.y !== y) {
      slot.material = material
      slot.cell = cell
      slot.x = x
      slot.y = y
      moved = true
    }
  }
  if (slots.length !== count) {
    slots.length = count
    moved = true
  }
  return moved
}

/** Each light's entry, counted from 1 in the store's order among the lights granted one, written in place; whether one moved. The
 *  order of the store, never the distance's: lights that keep their entries keep their numbers. */
function writeEntries(planner: Planner, count: number) {
  const { bySlot, plan } = planner
  const { entryOf } = plan
  let moved = entryOf.length !== count,
    entry = 0
  if (moved) entryOf.length = count
  for (let slot = 0; slot < count; slot++) {
    const next = bySlot[slot]?.granted ? ++entry : 0
    if (entryOf[slot] !== next) {
      entryOf[slot] = next
      moved = true
    }
  }
  return moved
}

/** Where a light's slot is, as the table's entry writes it: rewritten for each entry. */
const place = { x: 0, y: 0, slot: 0, side: 0 }

/** The table of `entries` entries written into the spare one, taken as the plan's where its floats moved. */
function writeTable(planner: Planner, shape: AtlasShape, fog: boolean, entries: number) {
  const { plan, bySlot, held } = planner
  const rows = tableRows(alignUp(entries, ENTRY_STEP), shape.side)
  const length = rows * shape.side * 4
  let table = planner.spare
  if (table.length !== length) table = new Float32Array(length)
  else table.fill(0)
  writeDefaultEntry(table, shape.slot, shape.side, fog)
  place.slot = shape.slot
  place.side = shape.side
  for (let slot = 0; slot < plan.entryOf.length; slot++) {
    const entry = plan.entryOf[slot]!
    if (entry === 0) continue
    const wearer = bySlot[slot]!
    const { cell } = held.get(wearer.material)!
    place.x = cell % shape.edge
    place.y = Math.floor(cell / shape.edge)
    writeEntry(table, entry, wearer.light, place)
  }
  if (sameValues(table, plan.table)) {
    planner.spare = table
    return
  }
  planner.spare = plan.table
  plan.table = table
  plan.rows = rows
}

/**
 * Plans an image's light patterns, filling the planner's plan in place; the lights' entries written into `store` where they moved. The
 * plan is walked again where the store, the settings or the eye may move it: the store's epoch, a setting or the version of the
 * materials (a material disposed, `lightPatternMaterialsVersion`) moved, or a limit leaves some light out — the atlas holds fewer
 * materials than the lights wear, or `maxLights` is below their number —: the lights are then taken nearest the eye first, a sun first
 * of all. A light gets an entry of the table, counted from 1 (entry 0 is none, and counts
 * as one against `maxLights`); its material a cell of the atlas, once however many lights wear it, or,
 * with no cell left, the light has none. A negative `maxLights` is no limit but the entries a kind word holds
 * (`LIGHT_PATTERN_ENTRIES`), which bound it too. The entries are numbered in the store's order and a material keeps its cell while it
 * stays: lights whose distances cross move neither, and the plan, its table and its version stand. `fogLocals` says whether the
 * volumetric fog's local lights read the functions (it is written in the table).
 */
export function planLightPatterns(
  planned: LightPatternPlanner,
  store: PlannedStore,
  shape: AtlasShape,
  maxLights: number,
  eye: ArrayLike<number>,
  fogLocals: boolean,
  materialOf: (id: string) => Material | undefined,
): LightPatternPlan {
  const planner = planned as Planner
  const { plan } = planner
  const materials = lightPatternMaterialsVersion()
  const fresh =
    planner.epoch !== store.epoch ||
    planner.materials !== materials ||
    planner.edge !== shape.edge ||
    planner.slotSize !== shape.slot ||
    planner.maxLights !== maxLights ||
    planner.fog !== fogLocals
  if (!fresh && !planner.limited) return plan
  walkWearers(planner, store, eye, materialOf)
  const room = shape.edge * shape.edge
  const allowed = maxLights < 0 ? LIGHT_PATTERN_ENTRIES : Math.min(maxLights, LIGHT_PATTERN_ENTRIES)
  // Every material met is kept before the lights are granted, counted or not.
  const distinct = countMaterials(planner)
  if (planner.order.length + 1 > allowed || distinct > room) sortNearestFirst(planner.order)
  const granted = grant(planner, allowed, room)
  placeCells(planner, room)
  const slotsMoved = writeSlots(planner, shape.edge)
  const entriesMoved = writeEntries(planner, store.count)
  // Entry 0 is none's.
  if (fresh || slotsMoved || entriesMoved) writeTable(planner, shape, fogLocals, granted + 1)
  if (slotsMoved || entriesMoved) plan.version++
  if (entriesMoved)
    for (let slot = 0; slot < store.count; slot++)
      store.assignLightPattern(slot, plan.entryOf[slot]!)
  planner.edge = shape.edge
  planner.slotSize = shape.slot
  planner.maxLights = maxLights
  planner.fog = fogLocals
  // The assignment moved the epoch itself: the plan is held as of it.
  planner.epoch = store.epoch
  planner.materials = materials
  planner.limited = plan.skipped > 0
  return plan
}
