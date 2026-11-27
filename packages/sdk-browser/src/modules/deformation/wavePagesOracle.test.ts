// The boxes of the pages the waves carry against develop's, the oracle: its arithmetic restated
// below in its own order of operations — each page's rest box carried to the world at every image,
// each quarter turn of a wave's span found by `wrap` —, and what its `updateWavePages` holds after
// each image: a page list's union over the placements drawing it, written when one of their
// records was, given back when a pose bounds nothing. Each page holds the oracle's six numbers, bit
// for bit, at every image of seeded seas: the waves' clock running and stopped, poses moved, by a
// bit, by a zero's sign — which moves no bit of a box — or bounding nothing, a placement drawn at
// rest, placements joined and let go, waves of another count. What a zero's sign alone moves, and
// what a plan found again keeps, is the guard of the rest boxes carried to the world: two tests of
// their own read it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { boxUnionBox } from '../../../../math/src/geometry/box.ts'
import { encloseTransform, ROUND, widenBox } from '../../../../math/src/geometry/boxEnclosure.ts'
import { HALF_PI } from '../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { wrap } from '../../../../math/src/scalar/reals.ts'
import { lcgRandom, type Random } from '../../../../math/src/sequence/random.ts'
import type { Waves } from '../../../../sdk-core/src/fluids/waves.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { updateWavePages } from './wavePages.ts'
import { join, letGo, pagesOf, pose, seaOf, wavesOf } from './wavePagesSea.fixture.ts'
import type { Root, Sea } from './wavePagesSea.fixture.ts'

const TRIG_ERROR = 2 ** -11
const world = new Float64Array(6),
  shift = new Float64Array(6),
  local = new Float64Array(6),
  error = new Float64Array(3)

/** Develop's `trigSpan`: the cosine's least and greatest over `[a, b]`, then the sine's. */
function trigSpan(a: number, b: number) {
  const [ca, cb, sa, sb] = [Math.cos(a), Math.cos(b), Math.sin(a), Math.sin(b)]
  const out = [Math.min(ca, cb), Math.max(ca, cb), Math.min(sa, sb), Math.max(sa, sb)]
  const first = ceilDiv(a, HALF_PI)
  for (let j = first; j <= Math.min(Math.floor(b / HALF_PI), first + 3); j++)
    out[[1, 3, 0, 2][wrap(j, 4)]] = wrap(j, 4) < 2 ? 1 : -1
  return out
}

/** Develop's `Waves.displacementBox` of the first `count` of `m`'s waves, into `shift`. */
function displacement(m: Waves, x0: number, z0: number, x1: number, z1: number, count: number) {
  shift.fill(0)
  for (let i = 0; i < Math.min(count, m.count); i++) {
    const [dx, dz, k] = [m.dirX[i], m.dirZ[i], m.k[i]]
    const near = Math.min(dx * x0, dx * x1) + Math.min(dz * z0, dz * z1)
    const far = Math.max(dx * x0, dx * x1) + Math.max(dz * z0, dz * z1)
    const [cosLo, cosHi, sinLo, sinHi] = trigSpan(k * near - m.phase[i], k * far - m.phase[i])
    const [across, along] = [m.lateral[i] * dx, m.lateral[i] * dz]
    shift[0] += Math.min(across * cosLo, across * cosHi)
    shift[3] += Math.max(across * cosLo, across * cosHi)
    shift[2] += Math.min(along * cosLo, along * cosHi)
    shift[5] += Math.max(along * cosLo, along * cosHi)
    shift[1] += m.amplitude[i] * sinLo
    shift[4] += m.amplitude[i] * sinHi
  }
}

/** Develop's slack of the float32 waves about the displaced world box `box`. */
function slack(m: Waves, count: number, box: Float64Array) {
  const far = box.reduce((most, v) => Math.max(most, Math.abs(v)), 0)
  let sum = 0
  for (let i = 0; i < Math.min(count, m.count); i++) {
    const phase = m.k[i] * 2 * far + Math.abs(m.phase[i])
    sum += (m.amplitude[i] + m.lateral[i]) * (TRIG_ERROR + ROUND * phase)
  }
  return sum
}

/** Develop's box of page `rec` of a placement at `e` (`inverse` its inverse) under the first
 *  `count` of `m`'s waves, in its frame — its own under none —; null where a transform bounds
 *  nothing. */
function pageBox(
  rec: PageRec,
  e: ArrayLike<number>,
  inverse: ArrayLike<number>,
  m: Waves | null,
  count: number,
) {
  const rest = Float64Array.from([rec.min, rec.max].flat())
  if (!m) return rest
  if (!encloseTransform(world, rest, e, error)) return null
  displacement(m, world[0], world[2], world[3], world[5], count)
  for (let c = 0; c < 6; c++) world[c] += shift[c]
  widenBox(world, slack(m, count, world))
  return encloseTransform(local, world, inverse, error) ? local : null
}

/** Develop's union of the boxes of `sea`'s list `l` over its placements at `ranks`; null where a
 *  pose bounds nothing. */
function groupBoxes(sea: Sea, l: number, ranks: number[]) {
  const list = sea.lists[l],
    boxes = new Float64Array(list.length * 6)
  for (const [n, rank] of ranks.entries()) {
    const e = sea.roots[rank].world.elements,
      entry = sea.entries[rank],
      model = sea.frame.wavesAlone(entry) ?? null,
      inverse = model ? sea.frame.waveInverse(entry, e) : e
    for (let k = 0; k < list.length; k++) {
      const box = pageBox(list[k], e, inverse, model, sea.frame.drawnWaves(entry))
      if (!box) return null
      if (n) boxUnionBox(boxes, k * 6, box)
      else boxes.set(box, k * 6)
    }
  }
  return boxes
}

/** What develop's `updateWavePages` holds on each of `sea`'s lists after an image that `moved`
 *  or not, into `held`: a list some placement draws, one of whose records was written anew, its
 *  union (`groupBoxes`) or none; any other list what it held. */
function expect(sea: Sea, moved: boolean, held: (Float64Array | null)[]) {
  if (!moved) return
  sea.lists.forEach((_, l) => {
    const ranks = sea.roots.flatMap((root, rank) => (root.list === l ? [rank] : []))
    if (ranks.some((rank) => sea.frame.dirty[sea.entries[rank]]))
      held[l] = groupBoxes(sea, l, ranks)
  })
}

/** Whether `rec` holds box `k` of `boxes`, bit for bit; none where `boxes` is null. */
function holds(rec: PageRec, boxes: Float64Array | null, k: number) {
  if (!boxes || !rec.moved) return !boxes && !rec.moved
  return [rec.moved.min, rec.moved.max].flat().every((v, c) => Object.is(v, boxes[k * 6 + c]))
}

/** What may happen to `root`'s pose before an image, by the draw `roll`: moved, moved by a bit or
 *  by a zero's sign, bounding nothing, or bounding nothing past some of its pages — the last two
 *  put back later —; or drawn at rest a while. Whether something did. */
function moveOne(roll: number, next: Random, sea: Sea, root: Root, later: (() => void)[]) {
  const e = root.world.elements
  if (roll < 0.1) pose(e, next)
  else if (roll < 0.14) e[12] += e[12] * Number.EPSILON
  else if (roll < 0.16) e[3] = -e[3]
  else if (roll < 0.19) {
    e[15] = 0
    later.push(() => (e[15] = 1))
  } else if (roll < 0.22) {
    e[3] = -1 / 50
    later.push(() => (e[3] = 0))
  } else if (roll < 0.25) {
    root.mesh.waves = null
    later.push(() => (root.mesh.waves = sea.surface))
  } else return false
  return true
}

/** What may happen before an image, by the draw `roll`: a placement moved (`moveOne`), joined or
 *  let go; the waves set again, of another count. */
function happen(roll: number, next: Random, sea: Sea, later: (() => void)[]) {
  const rank = Math.floor(next() * sea.roots.length)
  if (moveOne(roll, next, sea, sea.roots[rank], later)) return
  if (roll < 0.28 && sea.roots.length < 12) join(sea, next)
  else if (roll < 0.31 && sea.roots.length > 1) letGo(sea, rank)
  else if (roll < 0.33)
    sea.surface._declare({ level: 0, waves: wavesOf(next, 1 + Math.floor(next() * 6)) })
}

/** One image of `sea`: its records, then its pages' boxes, each page's the oracle's (`held`); the
 *  pages holding one. */
function image(sea: Sea, held: (Float64Array | null)[], at: string) {
  const moved = sea.frame.update()
  updateWavePages(sea.rt, sea.deformation, moved)
  expect(sea, moved, held)
  let holding = 0
  sea.lists.forEach((list, l) =>
    list.forEach((rec, k) => {
      assert.ok(holds(rec, held[l], k), `${at}, list ${l} page ${k}`)
      if (rec.moved) holding++
    }),
  )
  return holding
}

test('the boxes of the pages the waves carry are develop’s, bit for bit, image after image', () => {
  for (const seed of [3, 17, 29, 41]) {
    const next = lcgRandom(seed),
      sea = seaOf(next, 4 + Math.floor(next() * 3)),
      held: (Float64Array | null)[] = sea.lists.map(() => null),
      later: (() => void)[] = []
    let t = 0,
      last = 0,
      given = 0
    for (let f = 0; f < 300; f++) {
      if (next() < 0.85) sea.surface.setTime((t += 1 / 60))
      if (later.length && next() < 0.3) later.shift()!()
      happen(next(), next, sea, later)
      const holding = image(sea, held, `seed ${seed} image ${f}`)
      if (holding < last) given++
      last = holding
    }
    assert.ok(given > 0, `seed ${seed}: boxes held and given back`)
  }
})

/** A sea of one placement of four pages, imaged once, then its first page's rest box rewritten in
 *  place, which no cooked record is: it shows in the boxes once the placement's rest boxes are
 *  carried to the world again. The sea, what the oracle holds, the placement's pose. */
function restRewritten() {
  const sea = seaOf(lcgRandom(7), 0),
    held: (Float64Array | null)[] = sea.lists.map(() => null)
  sea.lists[0] = pagesOf(4, 8)
  join(sea, () => 0)
  image(sea, held, 'joined')
  sea.lists[0][0].min[1] -= 1
  return { sea, held, e: sea.roots[0].world.elements }
}

test('a pose a zero’s sign alone moves carries its rest boxes to the world again', () => {
  // No zero of a pose moves a bit of a box: those of its last row add to `w`'s 1, and any other's
  // product signs a bound only where every term of it is a zero, which the enclosure's error then
  // moves off zero (`encloseTransform`). The guard is read instead (`restRewritten`).
  const { sea, held, e } = restRewritten()
  sea.surface.setTime(1)
  assert.throws(() => image(sea, held, 'pose held'), /pose held, list 0 page 0/)
  e[3] = -e[3]
  sea.surface.setTime(2)
  image(sea, held, 'a zero’s sign moved')
})

test('a plan found again keeps the rest boxes carried for the poses that hold', () => {
  // What a group holds goes on to the group of its pages a plan finds again (`restRewritten`).
  const { sea, held, e } = restRewritten()
  sea.rt.layout.ranksEpoch++
  sea.surface.setTime(1)
  assert.throws(() => image(sea, held, 'found again'), /found again, list 0 page 0/)
  e[12] += 1
  sea.surface.setTime(2)
  image(sea, held, 'the pose moved')
})
