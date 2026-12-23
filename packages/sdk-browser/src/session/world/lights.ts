import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import { Box3, boxToFlat } from '../../../../sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Light } from '../../../../sdk-core/src/world/light/light.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import {
  addLightIrradiance,
  lampCasts,
  lampRecord,
  sunFallOf,
} from '../../../../sdk-core/src/world/light/lightRecord.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { isLightNode } from '../../scene/host/graph/kinds.ts'
import { emptyIrradiance } from '../../../../sdk-core/src/scene/core/environment.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { sameLightRecord } from '../../../../sdk-core/src/scene/light/equal.ts'
import { boxPointReach } from '../../../../math/src/geometry/boxDistance.ts'
import { NO_SKY, type WorldSky } from './worldModules.ts'
import { pictureOf } from '../../../../sdk-core/src/world/light/lightSourceSettings.ts'
import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** The light calls of a session (`api/lightApi.ts`) the world writes its lights through. */
type LightApi = {
  addLight(light: SceneLight): void
  setLight(id: string, patch: Partial<Omit<SceneLight, 'id'>>): void
  /** Gives the light of `light.id`, there already, this record whole. */
  replaceLight(light: SceneLight): void
  removeLight(id: string): void
}

const NONE: readonly Object3D[] = []

/** True when `node` is a light or one hangs under it: moving the node moves the light. */
function lightsUnder(node: Object3D): boolean {
  if (isLightNode(node)) return true
  for (const child of node.children) if (lightsUnder(child)) return true
  return false
}

/** The same optional members, so a patch of `next` over `last` leaves none of `last`'s behind. */
const sameKeys = (last: SceneLight, next: SceneLight) => {
  const keys = Object.keys(next)
  return keys.length === Object.keys(last).length && keys.every((key) => key in last)
}

/**
 * Keeps a session's light store equal to the lights of a scene. A light the page left unbounded
 * reaches the farthest corner of what the scene holds, seen from where it stands: the range is
 * derived from the scene's own extent, never picked. That extent is measured only for such a
 * lamp, and again only after something in the scene moved or changed (`boundsMoved`).
 *
 * The scene is walked for its lights once after its structure changed, by the first sync that
 * needs them: the walk keeps the nodes that hold a light — each light and every node above it,
 * whose move moves the light — and each holder's held children in its order. Every later sync
 * reads the lights through them alone, in the scene's order, and a pose write asks the holders
 * whether it moved a light. Until that walk, a pose write asks the moved subtree itself.
 * `slotOf` tells the slot the session's store holds a light at.
 * The sky module's lights (its sun) hang from no scene: each sync shows them last.
 */
export function createWorldLights(
  scene: Object3D,
  moduleSky: () => WorldSky = () => NO_SKY,
  slotOf: (id: string) => number = () => -1,
) {
  const state: LightsState = {
    scene,
    moduleSky,
    stored: new Map(),
    bounds: new Box3(),
    holders: new Set(),
    below: new Map(),
    shown: new Set(),
    pictures: new Map(),
    sh: emptyIrradiance(),
    next: 1,
    boundsStale: true,
    indexed: false,
    held: 0,
    surrounding: false,
  }
  const reachOf = (at: Vector3) => reach(state, at),
    sunRead = firstSun(state, slotOf)
  return joined({
    /** The session changed: its store starts empty. */
    reset() {
      state.stored.clear()
      state.boundsStale = true
    },
    /** Something that may hold content moved or changed: the extent is measured again. */
    boundsMoved() {
      state.boundsStale = true
    },
    /** A parent's children changed: the holders are let go — the next sync walks the scene for
     *  its lights — and the extent is measured again. */
    structure() {
      if (state.indexed) {
        state.holders.clear()
        state.below.clear()
        state.indexed = false
      }
      state.boundsStale = true
    },
    /** How many lights the scene held at the last sync. */
    get held() {
      return state.held
    },
    /** The pictures the rectangle lights shown at the last sync hold (`Light.sourceTexture`), by the id their records name them by. */
    get pictures(): ReadonlyMap<string, Texture> {
      return state.pictures
    },
    /** True when moving `node` moves a light. */
    holds: (node: Object3D) => (state.indexed ? state.holders.has(node) : lightsUnder(node)),
    sync: (api: LightApi) => sync(state, api, reachOf),
    sunFall: () => sunFall(state, sunRead),
    /** Whether a shown light casts shadows. */
    casts: () => someCasting(state, anyLight),
  })
}

/** What a world's lights hold between syncs (`createWorldLights`). */
type LightsState = {
  scene: Object3D
  /** The sky module's lights and parts, read at each sync. */
  moduleSky: () => WorldSky
  stored: Map<Light, { id: string; record: SceneLight }>
  bounds: Box3
  /** Every light of the scene and every node above one, as the last walk found them. */
  holders: Set<Object3D>
  /** Each holder's held children, in its order. */
  below: Map<Object3D, Object3D[]>
  /** A sync's scratch, kept so it allocates none: the lights it shows, in the scene's order, and
   *  what they give from every direction — handed to the store, which copies it. */
  shown: Set<Light>
  /** The pictures the shown rectangles hold, by their records' ids: rewritten by each sync. */
  pictures: Map<string, Texture>
  sh: number[]
  next: number
  boundsStale: boolean
  indexed: boolean
  held: number
  surrounding: boolean
}

/** `reach`'s scratch: the scene's bounds, flat. */
const boundsFlat = new Float64Array(6)

/** How far a lamp the page left unbounded reaches from `at`: the farthest corner of the scene. */
function reach(state: LightsState, at: Vector3) {
  const { bounds } = state
  if (state.boundsStale) bounds.setFromObject(state.scene)
  state.boundsStale = false
  const far = boxPointReach(boxToFlat(bounds, boundsFlat), 0, at.x, at.y, at.z)
  return Number.isFinite(far) && far > 0 ? far : 1
}

/** Whether `node` holds a light; if so it is kept, and its held children listed in order. */
function index(state: LightsState, node: Object3D): boolean {
  let holds = isLightNode(node)
  for (const child of node.children) {
    if (!index(state, child)) continue
    holds = true
    const list = state.below.get(node)
    if (list) list.push(child)
    else state.below.set(node, [child])
  }
  if (holds) state.holders.add(node)
  return holds
}

/** The lights under `node`, in order: each counted, a shown one kept with what it gives from
 *  every direction. A light lights while it and every node above it are visible, as a mesh is
 *  drawn; a hidden one is still held, so showing it again relights. */
function visit(state: LightsState, node: Object3D, lit: boolean) {
  for (const child of state.below.get(node) ?? NONE) {
    const showing = lit && child.visible
    if (isLightNode(child)) {
      state.held++
      if (showing) show(state, child)
    }
    visit(state, child, showing)
  }
}

/** A shown light: kept, and, giving light from every direction, what it gives added to the environment's
 *  irradiance. A sky light is no such light: the sky module's sky light lights the scene
 *  (`modules/sky/skyLight`), by the cube it captures. */
function show(state: LightsState, light: Light) {
  state.shown.add(light)
  if (addLightIrradiance(light, state.sh)) state.surrounding = true
}

function drop(state: LightsState, api: LightApi, light: Light, id: string) {
  api.removeLight(id)
  state.stored.delete(light)
}

/** The holders found, by the one walk after the scene's structure changed. */
function indexed(state: LightsState) {
  if (!state.indexed) index(state, state.scene)
  state.indexed = true
}

/** Calls `read` on each shown lamp that casts shadows, the scene's then the sky module's, as they
 *  stand ahead of the sync, until it answers true; whether it did. */
function someCasting(state: LightsState, read: (light: Light) => boolean) {
  indexed(state)
  for (const node of state.holders)
    if (isLightNode(node) && lampCasts(node) && rootedUnder(node, null, true) && read(node))
      return true
  for (const light of state.moduleSky().lights) if (lampCasts(light) && read(light)) return true
  return false
}

const anyLight = () => true

/** The sun a read looks for: the store's slot of the first one so far, and it. Rewritten by each. */
const first: { slot: number; sun: Light | undefined } = { slot: 0, sun: undefined }

/** Reads for `sunFall`, over `state` and the store's slot of a light's name. */
const firstSun = (state: LightsState, slotOf: (id: string) => number) => (light: Light) => {
  if (light.kind !== 'directional') return false
  const held = state.stored.get(light),
    slot = held ? slotOf(held.id) : -1
  // One the store does not hold yet comes after those it holds.
  const at = slot < 0 ? Infinity : slot
  if (!first.sun || at < first.slot) {
    first.sun = light
    first.slot = at
  }
  return false
}

/** How far the light of the sun the light patterns of the water are planned for falls, a metre of its
 *  way: the first the store holds of those that cast (`planImageCaustics`); 0 without one. */
function sunFall(state: LightsState, read: (light: Light) => boolean) {
  first.sun = undefined
  someCasting(state, read)
  const { sun } = first
  first.sun = undefined
  return sun ? sunFallOf(sun) : 0
}

/** Writes the lamps into the store and returns what every other light gives from every
 *  direction — ambient, sky over ground, probe — as the environment's irradiance, or
 *  undefined when none gives any. The coefficients are the next sync's to write again. */
function sync(
  state: LightsState,
  api: LightApi,
  reachOf: (at: Vector3) => number,
): number[] | undefined {
  const { scene, stored, shown, sh } = state
  indexed(state)
  shown.clear()
  state.pictures.clear()
  sh.fill(0)
  state.surrounding = false
  state.held = 0
  visit(state, scene, scene.visible)
  for (const light of state.moduleSky().lights) show(state, light)
  for (const [light, { id }] of stored) if (!shown.has(light)) drop(state, api, light, id)
  for (const light of shown) {
    const last = stored.get(light)
    const id = last?.id ?? `world-light-${state.next++}`
    const record = lampRecord(light, id, reachOf)
    if (!record) {
      if (last) drop(state, api, light, id)
      continue
    }
    if (record.sourceTexture !== undefined)
      state.pictures.set(record.sourceTexture, pictureOf(light)!)
    if (last && sameLightRecord(last.record, record)) continue
    // A lamp keeping its members is written in its slot; one gaining or losing one is
    // given its record whole, so no member of the former one survives.
    if (last && sameKeys(last.record, record)) api.setLight(id, record)
    else if (last) api.replaceLight(record)
    else api.addLight(record)
    stored.set(light, { id, record })
  }
  return state.surrounding ? sh : undefined
}
