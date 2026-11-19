// The tyre marks a vehicle's wheels lay after each step, from the words the physics writes of them
// alone: rubber where a tyre slides — a launch's wheelspin, a locked wheel, a slide across —, darker
// as it slides faster and as it is loaded more, none under the slide's start; a print on soft ground
// without a slide, a track's links its opposite; a strip cut where the tyre leaves the ground,
// touches another body or one that moves, and bent over a bump of its own ground; a node every
// segment's length, as wide as the contact; a tyre spinning on the spot, its contact trembling, lays
// no node in place; the ground's matter read as the physics reads it, a height field's quad that
// says nothing the body's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { carAt, GROUNDS, heldNodes, markRig } from './marks.fixture.ts'
import { GROUND } from '../../../physics/body/engine.ts'
import { presetMatterOf } from '../../../physics/kit.fixture.ts'
import { PHYSICS_MATERIALS } from '../../../physics/index.ts'
import { TRACK, TRACK_SAMPLE, TRACK_WORDS } from './markStore.ts'
import { WHEEL_GROUND, WHEEL_GROUND_WORDS } from './wheelGrounds.ts'

/** The distance between two points. */
const distance = (a: readonly number[], b: readonly number[]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** The strips' first nodes among `nodes`: none before them. */
const starts = (nodes: ReturnType<typeof heldNodes>) => nodes.filter((n) => n.previous < 0).length

/** The distance between each node and the one before it on its strip. */
function gaps(nodes: ReturnType<typeof heldNodes>) {
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  return nodes
    .filter((node) => node.previous >= 0)
    .map((node) => {
      const before = byIndex.get(node.previous)!
      return distance(node.point, before.point)
    })
}

test('a launch’s wheelspin lays rubber where the driven tyres spin, none where the front ones roll', () => {
  const { store, step } = markRig()
  // The rear tyres spin 8 m/s over the ground while the car creeps 0.06 m a step.
  for (let k = 0; k < 40; k++) step((w) => ({ ...carAt(k * 0.06)(w), along: w < 2 ? 0 : 8 }))
  const nodes = heldNodes(store)
  assert.equal(starts(nodes), 2, 'one strip a rear tyre')
  assert.ok(
    nodes.every((node) => node.point[0] < 1),
    'every node behind the middle: the rear tyres’',
  )
  assert.ok(nodes.length >= 14, `${nodes.length} nodes over 2.3 m, one every 0.3 m a strip`)
  assert.ok(
    nodes.every((node) => node.rubber === 1 && node.print === 0),
    'full rubber on asphalt',
  )
})

test('a locked wheel lays a node every segment’s length, its strip the contact’s share of the wheel', () => {
  const { store, step } = markRig()
  // Locked at 10 m/s: the tyre slides as fast as the car goes, 0.167 m a step.
  for (let k = 0; k < 30; k++) step((w) => ({ ...carAt((k * 10) / 60)(w), along: 10 }))
  const nodes = heldNodes(store)
  assert.equal(starts(nodes), 4)
  for (const gap of gaps(nodes))
    assert.ok(gap >= 0.25 - 1e-6 && gap <= 0.25 + 10 / 60 + 1e-6, `a gap of ${gap} m`)
  for (const { halfWidth } of nodes)
    assert.ok(Math.abs(halfWidth - (0.2 * 0.85) / 2) < 1e-5, `half width ${halfWidth}`)
  const births = nodes.map((node) => node.birth)
  assert.deepEqual(
    births,
    [...births].sort((a, b) => a - b),
    'born on the world’s clock, in order',
  )
})

test('a slide across the tyre lays its rubber too; under the slide’s start, nothing', () => {
  const across = markRig()
  for (let k = 0; k < 20; k++) across.step((w) => ({ ...carAt(k * 0.1)(w), across: 5 }))
  assert.ok(across.store.count > 0, 'a sideways slide marks')
  const slow = markRig()
  for (let k = 0; k < 20; k++) slow.step((w) => ({ ...carAt(k * 0.1)(w), across: 1, along: 0.5 }))
  assert.equal(slow.store.count, 0, 'a grip at its slip, 1.1 m/s, marks nothing')
})

test('the rubber darkens as the tyre slides faster and as it is loaded more', () => {
  /** Each wheel's rubber after four steps sliding at `along`, loaded `load(w)`. */
  const rubberAt = (along: number, load: (w: number) => number) => {
    const { store, step, made } = markRig()
    for (let k = 0; k < 4; k++) step((w) => ({ ...carAt(k * 0.3)(w), along, load: load(w) }))
    const { state } = store.byOwner.get(made)!
    return [0, 1, 2, 3].map((w) => state[w * TRACK_WORDS + TRACK.sample + TRACK_SAMPLE.rubber])
  }
  const even = () => 4000
  const [slow, fast] = [rubberAt(3, even)[0], rubberAt(5, even)[0]]
  assert.ok(slow > 0 && fast > slow && fast < 1, `${slow} at 3 m/s, ${fast} at 5 m/s`)
  // The weight leans on the rear pair: the mean load is 4500 N, the rear tyres take 6000.
  const leaning = rubberAt(5, (w) => (w < 2 ? 3000 : 6000))
  assert.ok(leaning[2] > leaning[0], `${leaning[2]} under 6000 N, ${leaning[0]} under 3000 N`)
  // On sand, rested on 4000 N, a wheel presses the ground's print times its load's share,
  // `2k / (1 + k)`: its full share on that load, four thirds on twice it, none without load.
  const sandy = markRig()
  sandy.made.set({ marks: { loadRest: 4000 } })
  const loads = [4000, 8000, 0, 4000]
  sandy.step((w) => ({ ...carAt(0)(w), body: GROUNDS.sand, load: loads[w] }))
  const pressed = sandy.store.byOwner.get(sandy.made)!.state
  const printOf = (w: number) => pressed[w * TRACK_WORDS + TRACK.sample + TRACK_SAMPLE.print]
  const ground = PHYSICS_MATERIALS.sand.print
  assert.ok(Math.abs(printOf(0) - ground) < 1e-12, 'its full share on its rest load')
  assert.ok(Math.abs(printOf(1) - (ground * 4) / 3) < 1e-12, 'twice the load, four thirds')
  assert.equal(printOf(2), 0, 'no load, no mark')
})

test('a jump cuts every strip; back on the ground a new one begins, nothing laid in the air', () => {
  const { store, step } = markRig()
  let x = 0
  const slide = () => {
    x += 0.2
    return (w: number) => ({ ...carAt(x)(w), along: 6 })
  }
  for (let k = 0; k < 10; k++) step(slide())
  step(() => null)
  const inTheAir = store.laid
  for (let k = 0; k < 10; k++) step(() => null)
  assert.equal(store.laid, inTheAir, 'nothing laid off the ground')
  x += 3
  for (let k = 0; k < 10; k++) step(slide())
  assert.equal(starts(heldNodes(store)), 8, 'two strips a wheel')
})

test('a kerb of the ground’s own body bends the strip; one of another body cuts it', () => {
  const { store, step } = markRig()
  for (let k = 0; k < 30; k++)
    step((w) => {
      const kerb = k >= 10 && k < 20 && w === 1
      return { ...carAt(k * 0.2)(w), along: 6, y: kerb ? 0.1 : 0 }
    })
  assert.equal(starts(heldNodes(store)), 4, 'over a bump of its own ground, the strip goes on')
  const other = markRig()
  for (let k = 0; k < 30; k++)
    other.step((w) => {
      const kerb = k >= 10 && k < 20 && w === 1
      return { ...carAt(k * 0.2)(w), along: 6, body: kerb ? GROUNDS.kerb : GROUNDS.asphalt }
    })
  assert.equal(starts(heldNodes(other.store)), 6, 'onto the kerb and off it, two strips more')
})

test('a wheel on a body that moves lays nothing: a mark would not follow it', () => {
  const { store, step, made } = markRig()
  for (let k = 0; k < 20; k++)
    step((w) => ({ ...carAt(k * 0.2)(w), along: 6, body: GROUNDS.crate }))
  assert.equal(store.count, 0)
  const { state } = store.byOwner.get(made)!
  for (let w = 0; w < 4; w++) assert.equal(state[w * TRACK_WORDS + TRACK.marking], 0)
})

test('a wheel on a cooked body that moves, which no mesh names, lays nothing either', () => {
  const { store, step, heard } = markRig()
  for (let k = 0; k < 20; k++)
    step((w) => ({ ...carAt(k * 0.2)(w), along: 6, body: GROUNDS.cooked }))
  assert.equal(store.count, 0, 'no mark left behind as the body goes')
  const { state } = heard()
  for (let w = 0; w < 4; w++) assert.equal(state[w * WHEEL_GROUND_WORDS + WHEEL_GROUND.moving], 1)
})

test('soft ground takes a print without a slide, its tread’s phase along the strip; a track’s links are its opposite', () => {
  const { store, step } = markRig()
  for (let k = 0; k < 10; k++) step((w) => ({ ...carAt(k * 0.3)(w), body: GROUNDS.sand }))
  const nodes = heldNodes(store)
  assert.ok(nodes.length > 4)
  assert.ok(
    nodes.every((n) => n.rubber === 0 && n.print === 0.5),
    'sand keeps half a print, no rubber',
  )
  const byIndex = new Map(nodes.map((node) => [node.index, node]))
  for (const node of nodes.filter((n) => n.previous >= 0)) {
    const before = byIndex.get(node.previous)!
    const reach = distance(node.point, before.point)
    assert.ok(Math.abs(node.tread - before.tread - reach / 0.04) < 1e-2, 'one phase a 0.04 m pitch')
  }
  const tracked = markRig('tracked')
  for (let k = 0; k < 10; k++)
    tracked.step((w) => ({ x: k * 0.3 + (w >> 1), z: w % 2 ? 1 : -1, body: GROUNDS.sand }))
  assert.ok(
    heldNodes(tracked.store).every((n) => n.print === -0.5),
    'a track’s links',
  )
})

test('a tyre spinning on the spot, its contact trembling a few millimetres, lays no node in place', () => {
  const { store, step } = markRig()
  // A slide forward first: each strip's segment has a direction.
  for (let k = 0; k < 6; k++) step((w) => ({ ...carAt(k * 0.3)(w), along: 8 }))
  const driven = store.laid
  // Then ten seconds on the spot, the rear tyres spinning at 12 m/s, each contact a few mm about.
  let seed = 1
  const tremble = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.006
  for (let k = 0; k < 600; k++)
    step((w) => {
      const at = carAt(1.5)(w)
      return { x: at.x + tremble(), z: at.z + tremble(), along: w < 2 ? 0 : 12 }
    })
  assert.ok(store.laid - driven <= 4, `${store.laid - driven} nodes laid on the spot`)
})

test('the ground’s matter is the body’s as the physics reads it: a sand height field that names no material, a group’s body', () => {
  const field = markRig()
  for (let k = 0; k < 6; k++)
    field.step((w) => ({ ...carAt(k * 0.3)(w), body: GROUNDS.sandField, rank: 0 }))
  const sand = PHYSICS_MATERIALS.sand
  assert.ok(field.store.count > 0, 'it takes a print')
  assert.ok(
    heldNodes(field.store).every((n) => n.print === sand.print && n.rubber === 0),
    'the body’s sand, a print and no rubber without a slide',
  )
  const group = markRig()
  for (let k = 0; k < 6; k++)
    group.step((w) => ({ ...carAt(k * 0.3)(w), along: 8, body: GROUNDS.group }))
  const { state } = group.heard()
  const none = presetMatterOf(undefined)
  assert.equal(state[GROUND.rubber], none.rubber, 'a group wears no material')
  assert.equal(state[GROUND.print], none.print)
})
