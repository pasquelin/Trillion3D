// What may happen to the roots of a world of the oracle of the whole reads between two images
// (`rereadWorld.fixture.ts`): `rereadOracle.test.ts` draws them, `rereadTwins.test.ts` plays some
// of them by name.
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { NO_DISTANCE_FIELD_ROOT } from '../../visibility/shader/castingMark.ts'
import { elementsAt, rankIn, rootOf, type World } from './rereadWorld.fixture.ts'

/** Numbers whose spellings meet or part, written into a world. */
const TRICKY = [-0, 0, NaN, 0.1 + 0.2, 0.30000000000000004, 0.3, 1e21]

/** What may happen to the roots between two images, each a name and how. */
export const EVENTS: [string, (world: World) => void][] = [
  [
    'move',
    (world) => {
      const rank = rankIn(world)
      elementsAt(world, rank)[12] += world.pick([2, -2, 0.5])
      worldMoved(world.cut[rank], world.word() % 5 ? rank : undefined)
    },
  ],
  [
    'move onto another',
    (world) => {
      const rank = rankIn(world)
      elementsAt(world, rank).set(world.pick(world.cut).world.elements)
      worldMoved(world.cut[rank], rank)
    },
  ],
  [
    'spell alike',
    (world) => {
      const rank = rankIn(world)
      elementsAt(world, rank)[world.pick([3, 7, 11, 13])] = world.pick(TRICKY)
      worldMoved(world.cut[rank], rank)
    },
  ],
  [
    'scale',
    (world) => {
      const rank = rankIn(world)
      elementsAt(world, rank)[0] = world.pick([100, 1, 0.00001])
      worldMoved(world.cut[rank], rank)
    },
  ],
  ['arrive', (world) => void world.cut.push(rootOf(world))],
  [
    'arrive where another stands',
    (world) => {
      const root = rootOf(world)
      ;(root.world.elements as Float64Array).set(world.pick(world.cut).world.elements)
      world.cut.push(root)
    },
  ],
  [
    'let go',
    (world) => {
      const rank = rankIn(world)
      world.cut[rank].parked = true
      rootWritten(rank)
    },
  ],
  [
    'hide or show',
    (world) => {
      const rank = rankIn(world)
      world.cut[rank].hidden = !world.cut[rank].hidden
      rootWritten(rank)
    },
  ],
  [
    'mark',
    (world) => {
      const rank = rankIn(world)
      world.cut[rank].mark = world.cut[rank].mark ? 0 : NO_DISTANCE_FIELD_ROOT
      rootWritten(rank)
    },
  ],
  [
    'new generation',
    (world) => {
      const rank = rankIn(world)
      const old = world.cut[rank]
      if (old.retired || old.hlod) return
      Object.assign(old, { retired: true, parked: true })
      rootWritten(rank)
      const elements = Float64Array.from(old.world.elements)
      world.cut.push({ ...old, world: { elements }, retired: false, parked: false })
    },
  ],
  [
    'generation back',
    (world) => {
      const rank = world.cut.findIndex((root) => root.retired)
      if (rank < 0) return
      Object.assign(world.cut[rank], { retired: false, parked: false })
      rootWritten(rank)
    },
  ],
  [
    'compact',
    (world) => {
      const { cut } = world
      let kept = 0
      for (let rank = 0; rank < cut.length; rank++) if (!cut[rank].parked) cut[kept++] = cut[rank]
      cut.length = kept
      world.ranksEpoch++
      rootWritten()
    },
  ],
  ['list made again', (world) => void (world.cut = [...world.cut])],
  [
    'cells drawn',
    (world) => {
      world.drawn = [world.word() % 2 === 0, world.word() % 2 === 0]
      world.redrawn = true
    },
  ],
  [
    'field built',
    (world) => {
      const root = world.cut.find((each) => each.runtime && !world.built.has(each))
      if (!root) return
      world.built.add(root)
      world.builds++
    },
  ],
  [
    'mover',
    (world) => {
      const rank = rankIn(world)
      if (!world.movers.delete(rank)) world.movers.add(rank)
      rootWritten(rank)
    },
  ],
  [
    'light groups',
    (world) => {
      world.phase = (world.phase + 1) % 3
      world.channelsRevision++
    },
  ],
  [
    'run-time imprints',
    (world) => void (world.word() % 4 === 0 && (world.runtimeImprints = !world.runtimeImprints)),
  ],
  ['one root twice', (world) => void (world.word() % 4 === 0 && world.cut.push(world.cut[0]))],
  ['a rank no root holds', () => rootWritten(9999)],
]

/** Between two images, the events `world` draws, each named in `world.done`. */
export function drawn(world: World) {
  for (let k = world.word() % 4; k > 0; k--) {
    const [name, event] = world.pick(EVENTS)
    event(world)
    world.done.add(name)
  }
}

/** The event named `name`. */
export const eventNamed = (name: string) => EVENTS.find((event) => event[0] === name)![1]
