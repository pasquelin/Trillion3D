import { BOX_VALUES } from '../../../../math/src/geometry/box.ts'
import type { SceneLight } from '../../../../sdk-core/src/scene/light/contracts.ts'
import type { SceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { rootWorldBox, type WorldMemo } from '../../geometry/selection/rootWorld.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { surfaceJournals } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { clearTouched, touch, untouched, type Touched } from './reach.ts'

/**
 * WHAT CHANGED IN THE SCENE THE CUBE CAPTURES SEE, read from the signals the engine already keeps for
 * its other caches, never a tracker of its own beside them: the roots' journal (`rootsRevision`, the
 * ranks it names, the list read again where it changed or a write names none), the journal of the
 * surfaces written (`surfaceJournals`), the light store's revisions (`transportEpoch`, a light's own
 * `revision`), and the sky light's epoch the probes restart on (`skyEpoch`). What it keeps is where
 * each thing stood when last seen, so a change touches where it stood and where it stands
 * (`reach.ts`): a root's world box, none while it is parked, hidden or let go; a lamp's place grown by
 * its range; the whole world for a sun, a light of no range or the sky light. The first look takes
 * the scene as it stands and touches nothing; a still scene reads four numbers a look.
 */

/** What the sight reads of a root (`ClusterRoot`). */
export interface SightRoot extends WorldMemo {
  parked?: boolean
  hidden?: boolean
  retired?: boolean
  left?: true
  worn?: { surface: PageSurface }
}

/** What the sight reads of a runtime. */
export interface SightRuntime {
  readonly layout: { readonly selectionRoots: readonly SightRoot[]; readonly ranksEpoch?: number }
  readonly lights: {
    readonly store: Pick<
      SceneLightStore,
      'transportEpoch' | 'ids' | 'slotOf' | 'revision' | 'light'
    >
  }
  readonly bounce: { readonly skyEpoch: number }
}

/** The box `root` stands in, none where it stands nowhere a capture sees. */
const placeOf = (root: SightRoot | undefined) =>
  !root || root.parked || root.hidden || root.retired || root.left ? undefined : rootWorldBox(root)

/** What the sight last read of the roots: the list, its length and compactions, the journal's
 *  number, and each rank's box — NaN where it stood nowhere. */
interface RootsSeen {
  list: readonly SightRoot[] | undefined
  count: number
  ranks: number
  revision: number
  boxes: Float64Array
}

/** Rank `rank` of `list` seen again: where its box is not the one held, both are touched. */
function seeRank(seen: RootsSeen, list: readonly SightRoot[], rank: number, t: Touched) {
  const now = placeOf(list[rank])
  const { boxes } = seen
  const at = rank * BOX_VALUES
  let same = true
  for (let k = 0; k < BOX_VALUES; k++)
    if (now ? boxes[at + k] !== now[k] : !Number.isNaN(boxes[at + k])) same = false
  if (same) return
  if (!Number.isNaN(boxes[at])) touch(t, boxes, at)
  if (now) touch(t, now)
  for (let k = 0; k < BOX_VALUES; k++) boxes[at + k] = now ? now[k] : NaN
}

/** Every root of `list` seen again; the ranks past its end that stood somewhere touched. */
function seeAll(seen: RootsSeen, list: readonly SightRoot[], t: Touched) {
  const held = seen.boxes
  const kept = Math.min(held.length, list.length * BOX_VALUES)
  for (let at = kept; at < held.length; at += BOX_VALUES)
    if (!Number.isNaN(held[at])) touch(t, held, at)
  seen.boxes = new Float64Array(list.length * BOX_VALUES).fill(NaN)
  seen.boxes.set(held.subarray(0, kept))
  for (let rank = 0; rank < list.length; rank++) seeRank(seen, list, rank, t)
}

/** The roots of `rt` seen since the last look, by the ranks the journal names where it can. */
function seeRoots(seen: RootsSeen, rt: SightRuntime, t: Touched) {
  const list = rt.layout.selectionRoots
  const ranks = rt.layout.ranksEpoch ?? 0
  const from = seen.revision
  const to = (seen.revision = rootsRevision())
  const reshaped = list !== seen.list || list.length !== seen.count || ranks !== seen.ranks
  seen.list = list
  seen.count = list.length
  seen.ranks = ranks
  if (reshaped || to - from > list.length) return seeAll(seen, list, t)
  for (let write = from; write < to; write++)
    if (writtenRank(write) < 0) return seeAll(seen, list, t)
  for (let write = from; write < to; write++) seeRank(seen, list, writtenRank(write), t)
}

/** The roots of `list` that wear a surface of `written`, where they stand, touched. */
function seeSurfaces(written: Set<PageSurface>, list: readonly SightRoot[], t: Touched) {
  for (const root of list) {
    const box = root.worn && written.has(root.worn.surface) ? placeOf(root) : undefined
    if (box) touch(t, box)
  }
  written.clear()
}

/** What a light touches: a lamp's place grown by its range; a sun, or one of no range, the world. */
interface LightSeen {
  readonly revision: number
  readonly place: readonly number[] | undefined
}

const placeOfLight = (light: SceneLight | undefined): LightSeen['place'] => {
  if (!light || light.kind === 'directional' || !light.position || light.range === undefined)
    return undefined
  const [x, y, z] = light.position
  const r = light.range
  return [x - r, y - r, z - r, x + r, y + r, z + r]
}

/** The lights of `store` that changed since `seen` was written — added, set or removed —, where they
 *  stood and where they stand touched. */
function seeLights(
  seen: Map<string, LightSeen>,
  store: SightRuntime['lights']['store'],
  t: Touched,
) {
  const gone = new Set(seen.keys())
  for (const id of store.ids) {
    gone.delete(id)
    const revision = store.revision[store.slotOf(id)]
    const was = seen.get(id)
    if (was?.revision === revision) continue
    const place = placeOfLight(store.light(id))
    if (was) touch(t, was.place)
    touch(t, place)
    seen.set(id, { revision, place })
  }
  for (const id of gone) {
    touch(t, seen.get(id)!.place)
    seen.delete(id)
  }
}

/** The sight of a runtime's scene: `take` reads what changed since its last look, `dispose` closes
 *  the surfaces' journal it holds. */
export function createSceneSight() {
  const roots: RootsSeen = {
    list: undefined,
    count: -1,
    ranks: NaN,
    revision: 0,
    boxes: new Float64Array(0),
  }
  const lights = new Map<string, LightSeen>()
  const last = { lights: NaN, sky: NaN }
  const written = surfaceJournals.open()
  const t = untouched()
  return {
    /** What changed since the last look (`Touched`, the sight's own, written over by the next);
     *  nothing at the first, which takes the scene as it stands. */
    take(rt: SightRuntime): Touched {
      const first = roots.list === undefined
      clearTouched(t)
      seeRoots(roots, rt, t)
      if (written.size) seeSurfaces(written, rt.layout.selectionRoots, t)
      const { store } = rt.lights
      if (store.transportEpoch !== last.lights) seeLights(lights, store, t)
      last.lights = store.transportEpoch
      if (rt.bounce.skyEpoch !== last.sky && !first) t.all = true
      last.sky = rt.bounce.skyEpoch
      if (first) clearTouched(t)
      return t
    },
    dispose: () => surfaceJournals.close(written),
  }
}

/** What `createSceneSight` made. */
export type SceneSight = ReturnType<typeof createSceneSight>
