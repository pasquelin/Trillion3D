// The worlds the oracle of the whole reads plays (`rereadOracle.test.ts`, `rereadTwins.test.ts`):
// seeded roots of compiled meshes, of meshes cut at run time and of none, two roots of an
// HLOD actor whose cell stand-ins place, and the list both tables read, as the actors' join makes it.
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import type { TrackedRoot } from '../distanceField/objectTable.ts'
import type { ImprintRoot } from './placements.ts'
import { MESH_SEVEN } from './placements.fixture.ts'
import { lcgWord } from '../../../../math/src/sequence/seeded.fixture.ts'

export type Root = { -readonly [K in keyof ImprintRoot]: ImprintRoot[K] }

/** A field of `mesh`, of `tile`, an HLOD cell's where `hlodCell` says so: a box 2 metres wide. */
export function fieldOf(mesh: number, tile?: number, hlodCell = false) {
  return { mesh, tile, hlodCell, min: [-1, -1, -1], max: [1, 1, 1] } as unknown as MeshField
}
/** Meshes 0 and 2 of a field each, mesh 1 of two tiles, mesh 7 of none. */
export const FIELDS = new Map([
  [0, [fieldOf(0)]],
  [1, [fieldOf(1, 0), fieldOf(1, 1)]],
  [2, [fieldOf(2, 0)]],
])
const CELL = fieldOf(50, undefined, true)
/** The imprints of `mesh`, an HLOD cell's where `hlodCell` says so: mesh 7's one imprint. */
const imprintsOf = (mesh: number, hlodCell = false): MeshImprints => ({
  ...MESH_SEVEN,
  mesh,
  hlodCell,
})
export const IMPRINTS = [imprintsOf(0), imprintsOf(1), imprintsOf(2), imprintsOf(50, true)]
const LOCAL_BOX = Float64Array.of(-1, -1, -1, 1, 1, 1)
export const WORN = [false, true].map((transparent) => ({
  surface: { version: 0, transparent, emissive: [0, 0, 0] },
}))

type Words = { word: () => number; pick: <T>(list: readonly T[]) => T }

/** A world matrix at one of a few places, so that roots meet. */
function placedAt(words: Words) {
  const x = (words.word() % 40) * 2
  return Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, words.word() % 3, 0, 1)
}

/** A root of a compiled mesh, cut at run time, or of a mesh of no field and no imprints. */
export function rootOf(words: Words): Root {
  const kind = words.word() % 10
  const root: Root = { world: { elements: placedAt(words) }, worldAt: 0, worn: words.pick(WORN) }
  if (kind < 7) root.mesh = kind % 3
  else if (kind < 9) Object.assign(root, { runtime: true, localBox: LOCAL_BOX })
  else root.mesh = 7
  return root
}

/** A seeded world of roots: the cut's, two roots of an HLOD actor among them, the list both tables
 *  read and what their syncs are given. */
export function worldOf(seed: number) {
  const word = lcgWord(seed)
  const words: Words = { word, pick: (list) => list[word() % list.length] }
  const cut: Root[] = []
  for (let k = 0; k < 24 + (word() % 24); k++) cut.push(rootOf(words))
  const hosts: Root[] = [0, 1].map(() => ({
    world: { elements: placedAt(words) },
    hlod: { cell: CELL.mesh, layer: 1 },
  }))
  for (const host of hosts) cut.push(host)
  return {
    ...words,
    cut,
    hosts,
    list: cut as readonly Root[],
    drawn: [false, false],
    joinedFrom: cut as readonly Root[],
    joinedCount: cut.length,
    joinedEpoch: 0,
    redrawn: false,
    built: new Set<TrackedRoot>(),
    builds: 0,
    ranksEpoch: 0,
    runtimeImprints: true,
    movers: new Set<number>(),
    phase: 0,
    channelsRevision: 0,
    done: new Set<string>(),
  }
}

export type World = ReturnType<typeof worldOf>

/** A stand-in for cell 50 at its actor's root `host`, at rank `rank`: its root's world, flags
 *  and mark read as they stand, the stand-in `at` of the list. */
const standIn = (host: Root, rank: number, instance: number | undefined, at: number): Root => ({
  field: CELL,
  instance,
  standsFor: rank,
  standIn: at,
  get world() {
    return host.world
  },
  get worldAt() {
    return host.worldAt
  },
  get parked() {
    return host.parked
  },
  get hidden() {
    return host.hidden
  },
  get mark() {
    return host.mark
  },
})

/** The list the tables read, as the actors' join makes it: the cut's roots, then the
 *  stand-ins of the cells drawn — another list, made again when the cut, its ranks or the cells
 *  drawn change —, the cut itself where none is drawn. */
export function join(world: World) {
  const { cut } = world
  if (
    cut === world.joinedFrom &&
    cut.length === world.joinedCount &&
    world.ranksEpoch === world.joinedEpoch &&
    !world.redrawn
  )
    return
  world.joinedFrom = cut
  world.joinedCount = cut.length
  world.joinedEpoch = world.ranksEpoch
  world.redrawn = false
  const standIns: Root[] = []
  world.hosts.forEach((host, instance) => {
    const rank = cut.indexOf(host)
    // The first instance names none, as the stand-ins of a lone placement of the world.
    const named = instance || undefined
    if (rank >= 0 && world.drawn[instance])
      standIns.push(standIn(host, rank, named, standIns.length))
  })
  world.list = standIns.length ? [...cut, ...standIns] : cut
}

export const rankIn = (world: World) => world.word() % world.cut.length
export const elementsAt = (world: World, rank: number) =>
  world.cut[rank].world.elements as Float64Array
