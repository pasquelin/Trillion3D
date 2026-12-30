// Two roots of one mesh at one world whose numbers spell alike — zeros of both signs, `NaN`s,
// infinities —, played step by step as one leaves and another comes back: after each image the
// two tables are those the text keys left (`rereadPlay.fixture.ts`), the surface atlas holding one
// placement of them, kept or taken back as the whole reads by text keys did.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { eventNamed } from './rereadEvents.fixture.ts'
import { disposePlayed, play } from './rereadPlay.fixture.ts'
import { elementsAt, FIELDS, type Root, type World, worldOf, WORN } from './rereadWorld.fixture.ts'

afterEach(disposePlayed)

/** A `NaN` of another payload, as a buffer may hold one. */
const OTHER_NAN = new Float64Array(Uint32Array.of(1, 0x7ff00000).buffer)[0]

/** Two numbers written at element `at` of the worlds of two roots of one mesh at one place: zeros
 *  of both signs, `NaN`s of two payloads and an infinity twice spell alike, infinities of two signs
 *  apart. Where both are finite, the distance fields place the twins as the surface atlas does. */
const TWINS = [
  { a: -0, b: 0, at: 12, alike: true },
  { a: 0, b: -0, at: 1, alike: true },
  { a: NaN, b: OTHER_NAN, at: 3, alike: true },
  { a: Infinity, b: Infinity, at: 7, alike: true },
  { a: -Infinity, b: -Infinity, at: 14, alike: true },
  { a: Infinity, b: -Infinity, at: 3, alike: false },
]

/** The surface atlas's placements after each of `twinSteps`, the twins alike, and apart. */
const HELD_ALIKE = [2, 2, 2, 2, 2, 3, 3, 2, 2, 2],
  HELD_APART = [3, 3, 2, 3, 3, 3, 3, 3, 3, 2]
/** The distance fields' after each: the twin that shared a placement takes one as the other moves away. */
const FIELDS_ALIKE = [2, 2, 2, 2, 3, 3, 3, 2, 2, 2]

/** A root of `mesh` 10 metres along, `value` at element `at` of its world. */
function standing(mesh: number, value: number, at: number): Root {
  const elements = Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1)
  elements[at] = value
  return { world: { elements }, worldAt: 0, worn: WORN[0], mesh }
}

/** The root at `rank` of the cut leaves: parked, it goes at the next compaction. */
function leave(world: World, rank: number) {
  world.cut[rank].parked = true
  rootWritten(rank)
}

/** The root at `rank` of the cut moved `by` metres across. */
function shift(world: World, rank: number, by: number) {
  elementsAt(world, rank)[13] += by
  worldMoved(world.cut[rank], rank)
}

/** What befalls a root of mesh 2 and two twins of `mesh` before each image: the first twin leaves,
 *  the other keeping the placement; another arrives where the first stood and shares it; the other
 *  moves away, and the one that arrived takes one back at the next whole read; the other moves
 *  back, and the next whole read makes the two one again; the other leaves, and the one that
 *  arrived keeps it. */
function twinSteps(mesh: number, { a, at }: (typeof TWINS)[number]): ((world: World) => void)[] {
  return [
    () => {},
    (world) => leave(world, 1),
    eventNamed('compact'),
    (world) => void world.cut.push(standing(mesh, a, at)),
    (world) => shift(world, 1, 4),
    eventNamed('list made again'),
    (world) => shift(world, 1, -4),
    eventNamed('list made again'),
    (world) => leave(world, 1),
    eventNamed('compact'),
  ]
}

test('twins at -0, NaN or infinity keep or take back one placement as the text keys did', () => {
  for (const mesh of [0, 1]) {
    const tiles = FIELDS.get(mesh)!.length
    for (const twins of TWINS) {
      const world = worldOf(0)
      const { a, b, at } = twins
      world.cut = [standing(2, 30, 12), standing(mesh, a, at), standing(mesh, b, at)]
      world.hosts = []
      world.list = world.cut
      world.joinedFrom = world.cut
      world.joinedCount = world.cut.length
      const steps = twinSteps(mesh, twins)
      const held = play(world, steps.length, (into, frame) => steps[frame](into))
      const placed = twins.alike ? HELD_ALIKE : HELD_APART
      const named = `mesh ${mesh}, twins ${TWINS.indexOf(twins)}`
      assert.deepStrictEqual(
        held.map((each) => each[1]),
        placed,
        `${named}: the surface atlas's placements`,
      )
      if (!Number.isFinite(a)) continue
      assert.deepStrictEqual(
        held.map((each) => each[0]),
        (twins.alike ? FIELDS_ALIKE : HELD_APART).map((count) => 1 + (count - 1) * tiles),
        `${named}: the distance fields' objects, a tile each`,
      )
    }
  }
})
