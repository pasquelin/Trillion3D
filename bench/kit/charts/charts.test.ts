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
import { car } from './car.ts'
import { cube } from './cube.ts'
import { atSpeed, ghostMotions, SPEEDS } from './ghost.ts'
import {
  isGhost,
  type Carrier,
  type Chart,
  type ChartEngine,
  type ChartPose,
  type History,
} from './chart.ts'
import { bloomOf } from './room.ts'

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

// Mutant: the car's way run read at a fixed speed whatever the slider, red on the step.
test('the car’s page drives it at the speed chosen, and the pause stands it', async (t) => {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
  const { world, dressed: chartWorld } = await dressed(t, car)
  assert.ok(isGhost(chartWorld))
  controls(car.controls ?? {}, chartWorld.onChange)
  pressControl('speed', 2)
  const x = () => chartWorld.mover.position.x
  world.render()
  const before = x()
  world.render()
  assert.ok(Math.abs(x() - before - (2 * STEP_MS) / 1000) < 1e-9, `${x() - before} m a step`)
  pressControl('pause', true)
  const paused = x()
  world.render()
  assert.equal(x(), paused, 'paused, it stands')
  assert.equal(world.drawing, true, 'paused, the world draws on')
})

// Mutant: `stand` leaving the drawing on, red on the frozen world.
test('a freeze stands the world and draws no image till it is let go', async (t) => {
  const page = globalThis as { benchControls?: unknown }
  const kept = page.benchControls
  delete page.benchControls
  t.after(() => (page.benchControls = kept))
  for (const chart of CHARTS.filter(({ controls }) => controls && 'freeze' in controls)) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    controls(chart.controls ?? {}, chartWorld.onChange)
    pressControl('freeze', true)
    assert.deepEqual([world.clock.paused, world.drawing], [true, false], `${chart.id}: frozen`)
    pressControl('freeze', false)
    assert.deepEqual([world.clock.paused, world.drawing], [false, true], `${chart.id}: let go`)
  }
})

// A chart may keep a pass out of its world, never the scene from a pass it leaves on: a node kept
// from the cards or the fields is what a ray of the reflections or of the screen probes leaving
// the screen meets nothing at — in a room with no sky, black (`reflection.ts`) —, one kept from
// the reflections what their captures and rays never see. Mutants: the reflections' block, or the
// indirect light's box, kept from its cards and fields again (`keepFrom(…, { shadow: true,
// cards: true, fields: true })`), each red; the reflections' block kept from their rays alone
// (`block.visibleInRayTracing = false`), red.
test('a chart keeps no node from the scene a pass it leaves on traces', async (t) => {
  for (const chart of CHARTS) {
    const { world } = await dressed(t, chart)
    const reflected = world.reflections.reflectionQuality !== 'off'
    const traced = reflected || world.indirectLight.screenProbes !== 'off'
    world.scene.traverse((node) => {
      const { affectIndirectLighting, affectDistanceFieldLighting } = node
      const { visibleInReflections, visibleInRayTracing } = node
      const kept = [
        ...(traced ? [affectIndirectLighting, affectDistanceFieldLighting] : []),
        ...(reflected ? [visibleInReflections, visibleInRayTracing] : []),
      ]
      assert.ok(!kept.includes(false), `${chart.id}: ${node.name || node.type} is kept from them`)
    })
  }
})

type ChartWorldOf = Awaited<ReturnType<typeof dressed>>['world']
type ChartNodeOf = Parameters<Parameters<ChartWorldOf['scene']['traverse']>[0]>[0]

/** Whether each history a ghost chart's world may keep runs, by the world's own switch: the shadow
 *  maps' cache is every world's, judged by what its mover casts (`CARRIES`). */
const RUNS: Record<Exclude<History, 'shadowMaps'> | 'occlusion', (world: ChartWorldOf) => boolean> =
  {
    temporal: (world) => world.temporalAntialiasing !== 'off',
    bounce: (world) => world.indirectLight.screenProbes !== 'off',
    reflections: (world) => world.reflections.reflectionQuality !== 'off',
    occlusion: (world) => world.ambientOcclusion.ambientOcclusion !== false,
  }

/** What the guard reads of a light. */
type LightRead = { castShadow: boolean; contactShadowLength: number }

/** The lights of `world`'s scene. */
function lightsOf(world: ChartWorldOf) {
  const lights: LightRead[] = []
  world.scene.traverse((node) => {
    if ('isLight' in node && node.isLight === true) lights.push(node as unknown as LightRead)
  })
  return lights
}

/** The switches by which a node takes part in the passes that light the room. */
const LIGHTING_SWITCHES = [
  'castShadow',
  'castContactShadow',
  'affectIndirectLighting',
  'affectDistanceFieldLighting',
  'visibleInReflections',
  'visibleInRayTracing',
] as const

/** Each switch of `LIGHTING_SWITCHES` of every node of `mover`'s tree. */
function presenceOf(mover: ChartNodeOf) {
  const switches: boolean[] = []
  mover.traverse((node) => switches.push(...LIGHTING_SWITCHES.map((name) => node[name])))
  return switches
}

/** Whether the mover carries its mark into the history the chart judges: its colour seen by it —
 *  the image, the bounce's cards and fields, the reflections' captures and rays —, its shadow cast
 *  into the maps, its contact shadow cast, or itself, in every pass that lights the room. */
const CARRIES: Record<
  Carrier,
  (mover: ChartNodeOf, history: History | 'every', world: ChartWorldOf) => boolean
> = {
  colour: (mover, history) =>
    history === 'bounce'
      ? mover.affectIndirectLighting && mover.affectDistanceFieldLighting
      : history === 'reflections'
        ? mover.visibleInReflections && mover.visibleInRayTracing
        : mover.visible,
  shadow: (mover, _, world) => mover.castShadow && lightsOf(world).some((l) => l.castShadow),
  contactShadow: (mover, _, world) =>
    mover.castContactShadow && lightsOf(world).some((l) => l.contactShadowLength > 0),
  presence: (mover, _, world) =>
    presenceOf(mover).every(Boolean) && lightsOf(world).some((l) => l.castShadow),
}

// A ghost chart isolates the one history it judges (`Isolation`): every other its world could keep
// is off; its mover carries its mark into it, and casts no shadow into the maps, nor any light a
// contact shadow, unless that is the mark; a mark of colour has no bloom spread its hue round it.
// A chart of every pass at once (`'every'`, a street's case) isolates none: it leaves every history
// on, its mover present in each. Mutants: the temporal resolve's chart leaving the reflections on
// (`keepOut` without `reflections`), the shadow cache's block kept from casting (`keepFrom(block,
// { shadow: true })`), the contact chart's sun casting no contact shadow (`sunContact: 0`), the
// bloom left on the temporal resolve's chart (`bloom: true` left out), the car's cabin kept from the
// reflections (`cabin.visibleInReflections = false`), each red.
test('a chart a ghost proof holds isolates one history, its mover carrying its mark into it', async (t) => {
  const held = CHARTS.filter(({ proof }) => proof.startsWith('tests/gpu/ghost/'))
  assert.ok(held.length > 0, 'ghost proofs hold charts')
  for (const chart of held) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    assert.ok(isGhost(chartWorld) && chartWorld.isolates, `${chart.id} isolates a history`)
    const { history, carrier } = chartWorld.isolates
    const { mover } = chartWorld
    assert.ok(CARRIES[carrier](mover, history, world), `${chart.id}: its mover carries its mark`)
    if (history === 'every') {
      for (const [name, runs] of Object.entries(RUNS))
        assert.ok(runs(world), `${chart.id}: ${name}`)
      continue
    }
    for (const [name, runs] of Object.entries(RUNS))
      assert.equal(runs(world), name === history, `${chart.id}: ${name} runs only if judged`)
    assert.equal(mover.castShadow, carrier === 'shadow', `${chart.id}: its mover's shadow`)
    const contact = lightsOf(world).some((l) => l.contactShadowLength > 0)
    assert.equal(contact, carrier === 'contactShadow', `${chart.id}: contact shadows`)
    if (carrier === 'colour') assert.ok(bloomOf(world)?.idle !== false, `${chart.id}: no bloom`)
  }
})

// Mutant: the mark that hides nothing (`colourMark` setting the colour whatever `shown`), red.
test('a ghost chart’s mark hides its signature and shows it again', async (t) => {
  for (const chart of CHARTS) {
    const { dressed: chartWorld } = await dressed(t, chart)
    if (!isGhost(chartWorld) || !chartWorld.isolates) continue
    const { mover, isolates } = chartWorld
    const { carrier } = isolates
    // A colour's signature, or the switches the mark turns.
    const read = () =>
      carrier === 'colour'
        ? signatureOf(mover, chartWorld.signature)
        : carrier === 'presence'
          ? presenceOf(mover)
          : [carrier === 'shadow' ? mover.castShadow : mover.castContactShadow]
    const shown = read()
    isolates.mark(false)
    const hidden = read()
    isolates.mark(true)
    assert.deepEqual(read(), shown, `${chart.id}: shown again as it was`)
    if (typeof shown === 'number' || typeof hidden === 'number') {
      assert.ok(Math.abs(Number(shown)) > 0, `${chart.id}: its colour carries its signature`)
      assert.ok(Math.abs(Number(hidden)) < 1e-12, `${chart.id}: its grey carries none`)
    } else {
      assert.ok(shown.every(Boolean), `${chart.id}: shown, it takes part`)
      assert.ok(!hidden.some(Boolean), `${chart.id}: hidden, it takes part in nothing`)
    }
  }
})

/** The signature `dot(colour, signature)` of the colour `mover` shows: its material's emissive one
 *  where it gives off light, else its own. */
function signatureOf(mover: ChartNodeOf, signature: readonly number[]) {
  const material = (mover as unknown as { material: Record<'color' | 'emissive', Rgb> }).material
  const { r, g, b } =
    material.emissive.r + material.emissive.g + material.emissive.b > 0
      ? material.emissive
      : material.color
  return r * signature[0]! + g * signature[1]! + b * signature[2]!
}
type Rgb = { r: number; g: number; b: number }
