// The many lights' hall (`many-lights.ts`): what each load lays of the crowd, up then down, and the
// share of it that casts; the shadows' switch over every caster; what moves moving on the world's
// clock and standing on a paused one; the hall dressed with the families a headless world has, no
// pictures made by code and no compiler run in the page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import type { ChartWorld } from './chart.ts'
import { manyLights } from './many-lights.ts'
import { manyLightsCrowdCasters, manyLightsCrowdCount } from './manyLightsCrowd.ts'

/** The lights standing in `world`'s scene, and how many of them cast a shadow. */
function lightsOf(world: ChartWorld) {
  let all = 0,
    casting = 0
  world.scene.traverse((node) => {
    if (!(node as { isLight?: boolean }).isLight) return
    all++
    if (node.castShadow) casting++
  })
  return { all, casting }
}

/** The hall dressed, its controls told, the tour off at its first station. */
async function hall(t: Parameters<typeof dressed>[0]) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, manyLights)
  controls(manyLights.controls!, chart.onChange)
  pressControl('tour', false)
  return world
}

// Mutants: a step that adds lamps in place of doubling them (`FEWEST * load`), red on the counts;
// casters chosen by a stride that is not a permutation (`k % 2`), red on the share.
test('the law of the load: eight lamps doubled at each step, the casting share from a thirty-second to a quarter', () => {
  assert.deepEqual([1, 2, 5, 10].map(manyLightsCrowdCount), [8, 16, 128, 4096])
  assert.deepEqual([1, 4, 5, 7, 10].map(manyLightsCrowdCasters), [1, 4, 10, 64, 1024])
})

// Mutant: a lower load that leaves the crowd's lamps in the scene (`show` skipped going down), red
// on the way back; a caster flag not cleared on a lamp a new load leaves uncast, red on the share.
test('each load lays its crowd and its casters, up then down', async (t) => {
  const world = await hall(t)
  const start = lightsOf(world)
  const fixed = start.all - manyLightsCrowdCount(5)
  const fixedCasting = start.casting - manyLightsCrowdCasters(5)
  assert.ok(fixed > 100, `the bays hold their own lamps: ${fixed}`)
  assert.ok(fixedCasting > 10, `and their own casters: ${fixedCasting}`)
  for (const load of [1, 3, 8, 6, 2, 1]) {
    pressControl('load', load)
    assert.deepEqual(
      lightsOf(world),
      {
        all: fixed + manyLightsCrowdCount(load),
        casting: fixedCasting + manyLightsCrowdCasters(load),
      },
      `load ${load}`,
    )
  }
})

// Mutant: the switch that turns the fixed casters and forgets the crowd's share (`apply` not
// called), red on the casters left; a load laid with the switch off that casts again, red too.
test('the shadows’ switch turns every caster, the crowd’s share at any load', async (t) => {
  const world = await hall(t)
  pressControl('shadows', false)
  assert.equal(lightsOf(world).casting, 0, 'none casts')
  pressControl('load', 7)
  assert.equal(lightsOf(world).casting, 0, 'nor at a new load')
  pressControl('shadows', true)
  pressControl('load', 5)
  const back = lightsOf(world).casting
  pressControl('load', 7)
  assert.equal(
    lightsOf(world).casting - back,
    manyLightsCrowdCasters(7) - manyLightsCrowdCasters(5),
  )
})

/** Where the first lamp of the rail stands. */
function runnerAt(world: ChartWorld) {
  const { x, y, z } = world.scene.getObjectByName('many-lights-runner-0')!.position
  return [x, y, z]
}

// Mutants: a motion read off the wall clock or carried from frame to frame, red on a paused clock;
// the rail's lamps written once, red on the moving clock.
test('what moves moves on the world’s clock and stands on a paused one', async (t) => {
  const world = await hall(t)
  world.render()
  const first = runnerAt(world)
  for (let tick = 0; tick < 6; tick++) world.render()
  const later = runnerAt(world)
  assert.notDeepEqual(later, first, 'the rail runs')
  pressControl('pause', true)
  for (let tick = 0; tick < 4; tick++) world.render()
  const stood = runnerAt(world)
  world.render()
  assert.deepEqual(runnerAt(world), stood, 'paused, it stands')
})
