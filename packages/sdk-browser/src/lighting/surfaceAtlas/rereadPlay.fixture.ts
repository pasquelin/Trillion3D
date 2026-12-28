// The two tables played beside their oracles over a world (`rereadWorld.fixture.ts`), the whole
// reads by text keys (`objectTrackerHead.fixture.ts`, `placementsHead.fixture.ts`): after each
// image, the distance fields' objects in the same order, of the same roots, ranks, instances,
// fields, assets and versions, the same records to write and regions named, the same atlas
// references; the surface atlas's placements told to the cache in the same order, under the same
// numbers, with the same roots and ranks, the same changes and versions. Read by
// `rereadOracle.test.ts` and `rereadTwins.test.ts`.
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { SurfaceAtlas } from '../../../../sdk-core/src/lighting/surfaceAtlas/state.ts'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import type { AtlasState } from '../distanceField/atlasState.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import { createHeadObjectTracker } from '../distanceField/objectTrackerHead.fixture.ts'
import { createObjectTracker } from '../distanceField/objectTracker.ts'
import { cacheOf, disposeMade, placementsOf } from './placements.fixture.ts'
import { createHeadPlacements } from './placementsHead.fixture.ts'
import { FIELDS, fieldOf, IMPRINTS, join, type Root, type World } from './rereadWorld.fixture.ts'

/** Past this radius, centimetres, the distance fields leave a placement out. */
const MAX_RADIUS = 5000

/** The oracles' placements played since the last `disposePlayed`. */
const heads: ReturnType<typeof createHeadPlacements>[] = []

/** Every placements played let go, the oracles' with the engine's: what a test file runs after
 *  each test. */
export function disposePlayed() {
  disposeMade()
  for (const placements of heads.splice(0)) placements.dispose()
}

/** A number for each object met, the same on both sides: roots, fields, distances. */
function numbering() {
  const ids = new Map<object, number>()
  return (thing: object | undefined) => {
    if (thing === undefined) return -1
    let id = ids.get(thing)
    if (id === undefined) ids.set(thing, (id = ids.size))
    return id
  }
}

type IdOf = ReturnType<typeof numbering>

/** An atlas that numbers the fields it is given and logs what it is asked. */
function loggingAtlas(idOf: IdOf) {
  const assets = new Map<MeshField, number>()
  const log: string[] = []
  const atlas = {
    reference(field: MeshField) {
      if (!assets.has(field)) assets.set(field, assets.size)
      log.push(`+${idOf(field)}`)
      return assets.get(field)!
    },
    release: (asset: number) => void log.push(`-${asset}`),
  } as unknown as AtlasState
  return { atlas, log }
}

/** What both trackers hand on. */
type Tracked = ReturnType<typeof createHeadObjectTracker>

/** What a tracker holds and hands on after an image. */
function trackedOf(tracker: Tracked, idOf: IdOf, log: string[]) {
  const objects = tracker.objects.map((entry) => [
    idOf(entry.root),
    entry.rank,
    entry.instance,
    idOf(entry.field),
    entry.asset,
    entry.version,
    entry.visible,
    entry.parked,
    entry.moving,
    entry.mark,
    idOf(entry.drawDistance),
    Array.from(entry.box),
    Array.from(entry.world),
  ])
  return {
    objects,
    upload: [...tracker.takeUpload()],
    modified: tracker.takeModified(),
    atlas: log.splice(0),
  }
}

/** What a cache holds and its changes, taken as an image takes them. */
function cachedOf(cache: SurfaceAtlas) {
  const placements = [...cache.placements.values()].map((at) => [
    at.id,
    at.order,
    Array.from(at.world),
    at.mesh.mesh,
    at.mesh.hlodCell,
    at.shareId,
    at.emissive,
    at.opaqueOrMasked,
    at.lightGroups,
    Array.from(at.bounds),
    at.visible,
  ])
  const changes = Object.values(cache.changes).map((list) => {
    const listed = Array.from(list.list.subarray(0, list.count))
    list.clear()
    return listed
  })
  return { placements, changes }
}

type Lookups = Pick<ReturnType<typeof placementsOf>, 'rootsOf' | 'ranksOf'>

/** What each number names, up to `upTo`, in the list the placements follow. */
const namedOf = (placements: Lookups, list: readonly Root[], upTo: number, idOf: IdOf) =>
  Array.from({ length: upTo }, (_, id) => [
    placements.rootsOf(id).map(idOf),
    placements.ranksOf(id, list),
  ])

/** The two tables and their oracles over `world` for `frames` images, what befalls the roots
 *  before each image `between`'s; the distance fields' objects and the surface atlas's placements
 *  held after each image. */
export function play(world: World, frames: number, between: (world: World, frame: number) => void) {
  const idOf = numbering()
  const engine = loggingAtlas(idOf)
  const head = loggingAtlas(idOf)
  const built = new Map<TrackedRoot, MeshField>()
  const runtime = (root: TrackedRoot) => {
    if (!world.built.has(root)) return undefined
    if (!built.has(root)) built.set(root, fieldOf(-1))
    return built.get(root)
  }
  const tracker = createObjectTracker(FIELDS, engine.atlas, runtime)
  const headTracker = createHeadObjectTracker(FIELDS, head.atlas, runtime)
  const [cache, headCache] = [cacheOf(), cacheOf()]
  const placements = placementsOf(IMPRINTS)
  const headPlacements = createHeadPlacements(IMPRINTS)
  heads.push(headPlacements)
  const moving = (rank: number) => world.movers.has(rank)
  const channelsOf = (rank: number) => (rank % 3 === world.phase ? 2 : 1)
  const held: [number, number][] = []
  let polled = 0,
    headPolled = 0
  for (let frame = 0; frame < frames; frame++) {
    between(world, frame)
    join(world)
    const { list, ranksEpoch, runtimeImprints, channelsRevision } = world
    const revision = rootsRevision()
    const epoch = world.builds * 2 + 1
    tracker.sync(list, moving, epoch, MAX_RADIUS, revision, writtenRank)
    headTracker.sync(list, moving, epoch, MAX_RADIUS, revision, writtenRank)
    placements.sync(cache, list, ranksEpoch, channelsOf, runtimeImprints, channelsRevision)
    headPlacements.sync(headCache, list, ranksEpoch, channelsOf, runtimeImprints, channelsRevision)
    const at = `seed's frame ${frame}`
    assert.deepStrictEqual(
      trackedOf(tracker, idOf, engine.log),
      trackedOf(headTracker, idOf, head.log),
      `${at}: the distance fields' table`,
    )
    assert.deepStrictEqual(cachedOf(cache), cachedOf(headCache), `${at}: the cache`)
    const { state } = headPlacements
    assert.deepStrictEqual(
      [placements.count, placements.version],
      [state.held.size, state.version],
      `${at}: the surface atlas's counts`,
    )
    polled += placements.polled
    headPolled += state.polled
    const upTo = state.nextId + 1
    assert.deepStrictEqual(
      namedOf(placements, list, upTo, idOf),
      namedOf(headPlacements, list, upTo, idOf),
      `${at}: what each number names`,
    )
    held.push([tracker.objects.length, placements.count])
  }
  // A part of the roots read again polls the placements that changed, where the oracle polls them all.
  assert.ok(polled <= headPolled, `${polled} placements polled for ${headPolled}`)
  return held
}
