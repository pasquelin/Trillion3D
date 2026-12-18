// The charts' index (`index.ts`) as the site reads it: every id unique, kebab case and its module's
// name, every proof on disk; no chart reaches past the engine's packages and the bench's kit — no
// Node module, nothing of the bench's Dawn side —, so the site's page runs it as it is; every motion
// a pure function of time, all of a chart's ending on one pose, which its proof's fresh worlds
// take; the page's controls play the chosen motion at the world's time, a headless world's ticks
// standing for its frames. What a chart keeps of its world for the passes it judges is
// `isolation.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { candidates, importFacts } from '../../../scripts/check/import-facts.ts'
import { controls, pressControl } from '../controls.ts'
import { CHARTS } from './index.ts'
import { car } from './car.ts'
import { cube } from './cube.ts'
import { atSpeed, ghostMotions, SPEEDS } from './ghost.ts'
import { isGhost, type ChartPose } from './chart.ts'
import { freshPanels } from '../controls.fixture.ts'
import { dressed, panelled, STEP_MS } from './charts.fixture.ts'

const FOLDER = 'bench/kit/charts'
/** Where a chart's proof stands: a GPU proof on Dawn, or the checker of a play of its page in a
 *  browser (`bench/runner/charts/`), where a display's beat exists. */
const PROOF = /^(tests\/gpu\/.+\.gpu\.ts|bench\/runner\/charts\/\w+Check\.ts)$/
/** Where a chart's imports may lead: the engine's packages, the bench's kit. */
const ALLOWED = ['packages/', 'bench/kit/']

/** The imports of `entry` and of the kit's modules it reaches, each refused where it leads out of
 *  `ALLOWED` or names no module of the repository (a Node module, a package by name): the
 *  importer and the specifier. A module of the packages is the engine's, not walked. */
function importsOutside(entry: string) {
  const seen = new Set<string>(),
    refused: string[] = []
  const visit = (file: string) => {
    if (seen.has(file)) return
    seen.add(file)
    const facts = importFacts(file, readFileSync(join(REPOSITORY_ROOT, file), 'utf8'))
    const specifiers = [
      ...facts.imports.map(({ specifier }) => specifier),
      ...facts.reExports.map(({ specifier }) => specifier),
      ...facts.stars,
    ]
    for (const specifier of specifiers) {
      const target = candidates(file, specifier).find((path) =>
        existsSync(join(REPOSITORY_ROOT, path)),
      )
      if (!target || !ALLOWED.some((folder) => target.startsWith(folder)))
        refused.push(`${file} → ${specifier}`)
      else if (target.startsWith('bench/kit/')) visit(target)
    }
  }
  visit(entry)
  return refused
}

// Mutant: a third sentence, or a parenthesis, in a chart's `right`, red on its words.
test('every chart has a unique kebab id, its module of that name, short words and its proof on disk, or owed', () => {
  const ids = CHARTS.map(({ id }) => id)
  assert.deepEqual([...new Set(ids)], ids, 'the ids are unique')
  for (const { id, proof, owed, shows, right } of CHARTS) {
    // Read in a narrow banner over the image: two sentences at most, no parenthesis.
    for (const words of [shows, right]) {
      assert.ok((words.match(/[.!?](\s|$)/g) ?? []).length <= 2, `${id}: ${words}`)
      assert.doesNotMatch(words, /[()]/, `${id}: no parenthesis`)
    }
    assert.match(id, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${id} is kebab case`)
    assert.ok(existsSync(join(REPOSITORY_ROOT, FOLDER, `${id}.ts`)), `${id}.ts holds the chart`)
    assert.match(proof, PROOF, `${id}: ${proof} is a GPU proof or a browser play's checker`)
    // A proof another lot owes is named with it; once on disk, the debt is gone.
    const onDisk = existsSync(join(REPOSITORY_ROOT, proof))
    if (owed) assert.ok(!onDisk, `${id}: ${proof} is on disk, \`owed\` goes`)
    else assert.ok(onDisk, `${id}: ${proof} is on disk`)
  }
})

// Mutant: a chart importing `node:fs`, or a module of `bench/dawn/`, is refused by name.
test('a chart imports nothing but the engine’s packages and the bench’s kit', () => {
  // The index imports every chart: one walk from it reads each, a refusal naming its importer.
  assert.deepEqual(importsOutside(`${FOLDER}/index.ts`), [])
})

test('every motion is a pure function of time, and a chart’s motions all end on one pose', async (t) => {
  for (const chart of CHARTS) {
    const chartWorld = (await dressed(t, chart)).dressed
    if (!isGhost(chartWorld)) continue
    const ends = Object.entries(chartWorld.motions).map(([name, motion]) => {
      assert.ok(motion.seconds > 0, `${chart.id} ${name} lasts`)
      for (const share of [0, 0.25, 0.5, 0.999, 1])
        assert.deepEqual(
          motion.at(share * motion.seconds),
          motion.at(share * motion.seconds),
          `${chart.id} ${name}: one pose at ${share}`,
        )
      assert.notDeepEqual(motion.at(0), motion.at(motion.seconds), `${chart.id} ${name} moves`)
      assert.deepEqual(motion.at(motion.seconds + 1), motion.at(motion.seconds), 'still past it')
      return motion.at(motion.seconds)
    })
    for (const end of ends) assert.deepEqual(end, ends[0], `${chart.id}: one final pose`)
  }
})

test('a motion at a speed walks its path in its time divided, to the same end', () => {
  const base = ghostMotions(
    { mover: [0, 0, 0], eye: [0, 0, 5], target: [0, 0, 0] },
    [4, 0, 0],
    [0, 0, 0],
    2,
  ).object
  const fast = atSpeed(base, SPEEDS.veryFast)
  assert.equal(fast.seconds, 2 / 16)
  assert.deepEqual(fast.at(0.05), base.at(0.8))
  assert.deepEqual(fast.at(fast.seconds), base.at(base.seconds))
})

// Mutant: the cubes taken away one short, red on the count after the fall.
test('the cube chart lays the count of cubes asked, up and down, the camera backing off', async (t) => {
  freshPanels(t)
  const { world, dressed: chartWorld } = await dressed(t, cube)
  // The room and its lights, before the controls lay the first cube.
  const room = world.scene.children.length
  controls(cube.controls ?? {}, chartWorld.onChange)
  const near = world.camera.position.z
  pressControl('count', 100)
  assert.equal(world.scene.children.length, room + 100)
  assert.ok(world.camera.position.z > near, 'the camera frames the grid')
  pressControl('count', 25)
  assert.equal(world.scene.children.length, room + 25)
})

// Mutants: the grid's `setVisible` left out of `onChange`, red on the grid the control hides; the
// grid hidden at first, red on the first reading.
test('the cube chart shows the guides’ ground grid at first, and its control hides and shows it', async (t) => {
  let grid: { readonly visible: boolean } | undefined
  await panelled(t, cube, undefined, (world) => {
    const made = world.guides.grid.bind(world.guides)
    t.mock.method(
      world.guides,
      'grid',
      (...args: Parameters<typeof made>) => (grid = made(...args)),
    )
  })
  assert.ok(grid, 'the chart draws a ground grid')
  assert.equal(grid.visible, true, 'shown at first')
  pressControl('groundGrid', false)
  assert.equal(grid.visible, false, 'its control hides it')
  pressControl('groundGrid', true)
  assert.equal(grid.visible, true, 'and shows it again')
})

// Mutants: the `turnedAt` guard removed (`if (time === turnedAt) return`), red on the turn a paused
// frame leaves standing; `turnedAt = NaN` left out of `lay`, red on the cube a new count adds, which
// stays unturned.
test('the cube chart writes no turn on a paused clock, and turns the cubes a new count adds', async (t) => {
  freshPanels(t)
  const { world, dressed: chartWorld } = await dressed(t, cube)
  const room = world.scene.children.length
  controls(cube.controls ?? {}, chartWorld.onChange)
  const cubes = () => world.scene.children.slice(room)
  pressControl('count', 2)
  for (let tick = 0; tick < 3; tick++) world.render()
  const turn = cubes()[0]!.rotation.y
  assert.ok(turn > 0, 'the cubes turn with the clock')
  pressControl('pause', true)
  world.render()
  // A sentinel no turn of the clock can be: a paused frame that writes the turn again overwrites it.
  cubes()[0]!.rotation.y = 99
  world.render()
  assert.equal(cubes()[0]!.rotation.y, 99, 'paused, no turn is written again')
  pressControl('count', 3)
  world.render()
  assert.equal(cubes()[0]!.rotation.y, turn, 'a new count turns them at the next frame')
  assert.equal(cubes()[2]!.rotation.y, turn, 'the cube it adds turns with the others')
})

// Mutant: the player placing the pose of the motion's start whatever the time, red on the place.
test('the page’s controls play the chosen motion and speed at the world’s time, and the pause stands it', async (t) => {
  freshPanels(t)
  /** The first tick lives no time: the motion starts at it, then lives a step a tick. */
  const TICKS = 7
  const lived = ((TICKS - 1) * STEP_MS) / 1000
  for (const chart of CHARTS.filter(({ controls }) => controls?.motion)) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    assert.ok(isGhost(chartWorld), `${chart.id} offers motions`)
    controls(chart.controls ?? {}, chartWorld.onChange)
    assert.equal(world.maxFrameRate, Infinity, `${chart.id}: no ceiling at first`)
    pressControl('imagesPerSecondAtMost', '12')
    assert.equal(world.maxFrameRate, 12, `${chart.id}: the ceiling caps the frames`)
    const eye = world.camera.position
    // The world's time is its steps', to the rounding of their sum.
    const at = (pose: ChartPose, what: string) =>
      assert.ok(
        Math.hypot(eye.x - pose.eye[0], eye.y - pose.eye[1], eye.z - pose.eye[2]) < 1e-9,
        `${chart.id}: ${what}, ${[eye.x, eye.y, eye.z]} for ${pose.eye}`,
      )
    // The slow speed first, then the motion and the speed chosen, each played from its start.
    const both = chartWorld.motions.both!
    for (const [speed, factor] of [
      ['slow', SPEEDS.slow],
      ['normal', SPEEDS.normal],
    ] as const) {
      pressControl('motion', 'both')
      pressControl('speed', speed)
      for (let tick = 0; tick < TICKS; tick++) world.render()
      at(atSpeed(both, factor).at(lived), `the eye of its time at ${speed}`)
    }
    pressControl('pause', true)
    world.render()
    at(both.at(lived), 'paused, it stands')
  }
})

// Mutants: the car's way run read at a fixed speed whatever the slider, red on the step; read from
// the world's time (`time * speed`), red on the step after the new speed.
test('the car’s page drives it at the speed chosen, a new speed going on from where it stands, and the pause stands it', async (t) => {
  const { world, dressed: chartWorld } = await panelled(t, car)
  pressControl('speed', 2)
  const x = () => chartWorld.mover.position.x
  world.render()
  const before = x()
  world.render()
  assert.ok(Math.abs(x() - before - (2 * STEP_MS) / 1000) < 1e-9, `${x() - before} m a step`)
  pressControl('speed', 20)
  const stood = x()
  world.render()
  assert.ok(Math.abs(x() - stood) <= (20 * STEP_MS) / 1000 + 1e-9, `${x() - stood} m, no jump`)
  pressControl('pause', true)
  const paused = x()
  world.render()
  assert.equal(x(), paused, 'paused, it stands')
  assert.equal(world.drawing, true, 'paused, the world draws on')
})

// Mutant: `keepOut` writing nothing for `false`, red on the switch turned back on.
test('the car’s switch keeps a pass out and gives it back to the world’s preset', async (t) => {
  freshPanels(t)
  const { world, dressed: chartWorld } = await dressed(t, car)
  const preset = world.indirectLight.viewProbes
  controls(car.controls ?? {}, chartWorld.onChange)
  pressControl('indirectLight', false)
  assert.equal(world.indirectLight.viewProbes, 'off', 'switched off')
  pressControl('indirectLight', true)
  assert.notEqual(preset, 'off', 'the preset runs the pass')
  assert.equal(world.indirectLight.viewProbes, preset, 'switched on, the preset')
})

// Mutant: the car's walk without its `move` (the body set at the pose's place), red on the ride.
test('the car placed at a pose rides on its wheels, turned by the way run', async (t) => {
  const { dressed: chartWorld } = await dressed(t, car)
  const { mover, motions, place } = chartWorld
  const wheel = mover.children.at(-1)!
  const at = (time: number) => {
    place(motions.object!.at(time))
    return [mover.position.y, wheel.rotation.z] as const
  }
  const [startY, startTurn] = at(0)
  const [endY, endTurn] = at(motions.object!.seconds)
  assert.ok(startY > 0 && startY === endY, `the body rides at ${startY}, then ${endY}`)
  assert.notEqual(startTurn, endTurn, 'the wheels turn')
})

// Mutant: `stand` leaving the drawing on, red on the frozen world.
test('a freeze stands the world and draws no image till it is let go', async (t) => {
  freshPanels(t)
  for (const chart of CHARTS.filter(({ controls }) => controls && 'freeze' in controls)) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    controls(chart.controls ?? {}, chartWorld.onChange)
    pressControl('freeze', true)
    assert.deepEqual([world.clock.paused, world.drawing], [true, false], `${chart.id}: frozen`)
    pressControl('freeze', false)
    assert.deepEqual([world.clock.paused, world.drawing], [false, true], `${chart.id}: let go`)
  }
})
