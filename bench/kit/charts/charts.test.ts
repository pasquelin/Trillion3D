// The charts' index (`index.ts`) as the site reads it: every id unique, kebab case and its module's
// name, every proof on disk; no chart reaches past the engine's packages and the bench's kit — no
// Node module, nothing of the bench's Dawn side —, so the site's page runs it as it is; every motion
// a pure function of time, all of a chart's ending on one pose, which its proof's fresh worlds
// take; and the page's controls play the chosen motion at the world's time, a headless world's
// ticks standing for its frames.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { candidates, importFacts } from '../../../scripts/check/import-facts.ts'
import { headless } from '../../../packages/sdk-browser/src/api/headlessFamily.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { controls, pressControl } from '../controls.ts'
import { CHARTS } from './index.ts'
import { cube } from './cube.ts'
import { atSpeed, ghostMotions, SPEEDS } from './ghost.ts'
import { isGhost, type Chart, type ChartEngine, type ChartPose } from './chart.ts'

const FOLDER = 'bench/kit/charts'
/** Where a chart's proof stands: a GPU proof on Dawn, or the checker of a play of its page in a
 *  browser (`bench/runner/charts/`), where a display's beat exists. */
const PROOF = /^(tests\/gpu\/.+\.gpu\.ts|bench\/runner\/charts\/\w+Check\.ts)$/
/** Where a chart's imports may lead: the engine's packages, the bench's kit. */
const ALLOWED = ['packages/', 'bench/kit/']
const ENGINE: ChartEngine = { geometry, light, material, math, object }
/** The step a headless world ticks by, ms: 12 images a second. */
const STEP_MS = 1000 / 12

/** A headless world dressed by `chart` (`Dressed`), let go after the test. */
async function dressed(t: TestContext, chart: Chart) {
  const world = (await headless()).createWorld(null, {
    fixedTimeStep: STEP_MS,
    interactive: false,
  })
  t.after(() => world.dispose())
  return { world, dressed: chart.dress(world, ENGINE) }
}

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
  assert.deepEqual(importsOutside(`${FOLDER}/index.ts`), [])
  for (const { id } of CHARTS) assert.deepEqual(importsOutside(`${FOLDER}/${id}.ts`), [], id)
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
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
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

// Mutant: the player placing the pose of the motion's start whatever the time, red on the place.
test('the page’s controls play the chosen motion and speed at the world’s time, and the pause stands it', async (t) => {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
  /** The first tick lives no time: the motion starts at it, then lives a step a tick. */
  const TICKS = 7
  const lived = ((TICKS - 1) * STEP_MS) / 1000
  for (const chart of CHARTS) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    if (!isGhost(chartWorld)) continue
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

// A chart may keep a pass out of its world, never the scene from a pass it leaves on: a node kept
// from the cards or the fields is what a ray of the reflections or of the screen probes leaving
// the screen meets nothing at — in a room with no sky, black (`reflection.ts`) —, one kept from
// the reflections what their captures and rays never see. Mutants: the reflections' block, or the
// indirect light's box, kept from its cards and fields again (`keepFrom(…, { shadow: true,
// cards: true, fields: true })`), each red.
test('a chart keeps no node from the scene a pass it leaves on traces', async (t) => {
  for (const chart of CHARTS) {
    const { world } = await dressed(t, chart)
    const reflected = world.reflections.reflectionQuality !== 'off'
    const traced = reflected || world.indirectLight.screenProbes !== 'off'
    world.scene.traverse((node) => {
      const { affectIndirectLighting, affectDistanceFieldLighting, visibleInReflections } = node
      const kept = [
        ...(traced ? [affectIndirectLighting, affectDistanceFieldLighting] : []),
        ...(reflected ? [visibleInReflections] : []),
      ]
      assert.ok(!kept.includes(false), `${chart.id}: ${node.name || node.type} is kept from them`)
    })
  }
})
