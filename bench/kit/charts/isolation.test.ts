// What a chart keeps of its world for the passes it judges (`Isolation`): dressed, the page's view —
// every pass at its quality preset's value, every node in each —; its isolation on (the `isolated`
// control on a page; a proof sets it on where it dresses it), the proof's view. No node kept from
// the scene a pass it leaves on traces, in either; isolated, a ghost chart isolating the one history
// it judges, its mover carrying its mark into it — or every history at once, its mover present in
// each —; its isolation turned on and off any number of times, the page's view given back; and its
// mark hiding its signature and showing it again.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { CHARTS } from './index.ts'
import { isGhost, type Carrier, type Chart, type ChartWorld, type History } from './chart.ts'
import { freshPanels } from '../controls.fixture.ts'
import { colourOf, dressed, headlessWorld, hueOf } from './charts.fixture.ts'
import { controls, pressControl } from '../controls.ts'
import { LIGHTING_SWITCHES } from './room.ts'

/** The charts whose isolation is a control of their page (`GHOST_CONTROLS`, `isolated`). */
const ISOLABLE = CHARTS.filter(({ controls }) => controls?.isolated !== undefined)

/** `chart` dressed, and, where its isolation is a control, its panel laid as a page lays it and
 *  the control turned on: the proof's view. Its panels emptied by the test (`freshPanels`). */
async function isolated(t: TestContext, chart: Chart) {
  const opened = await dressed(t, chart)
  if (!ISOLABLE.includes(chart)) return opened
  controls(chart.controls ?? {}, opened.dressed.onChange)
  pressControl('isolated', true)
  return opened
}

/** Each pass a chart may keep out of `world` (`keepOut`): its level or its switch, as it reads. */
const passesOf = (world: ChartWorld) => ({
  temporal: world.temporalAntialiasing,
  indirect: world.indirectLight.viewProbes,
  reflections: world.reflections.reflectionQuality,
  occlusion: world.ambientOcclusion.ambientOcclusion,
  bloom: world.bloom.bloomQuality,
})
type Passes = ReturnType<typeof passesOf>

/** Whether a pass runs at its level or its switch (`passesOf`): neither `'off'` nor `false`. */
const runs = (value: Passes[keyof Passes]) => value !== 'off' && value !== false

/** The passes whose levels or switches each history a ghost chart's world may keep runs by, which
 *  its isolation leaves on: the shadow maps' cache is every world's, judged by what its mover casts
 *  (`CARRIES`); the screen traces answer in the place of the view probes and of the reflections, at
 *  their levels, whose probes draw the vectors a mover's history is found by
 *  (`bench/kit/charts/screen-trace.ts`). */
const RUNS_BY: Record<History, readonly (keyof Passes)[]> = {
  temporal: ['temporal'],
  bounce: ['indirect'],
  reflections: ['reflections'],
  shadowMaps: [],
  screenTraces: ['indirect', 'reflections'],
}
/** The passes a chart's isolation may keep out that keep a history of their own. */
const HISTORIES: readonly (keyof Passes)[] = ['temporal', 'indirect', 'reflections', 'occlusion']

// A chart may keep a pass out of its world, never the scene from a pass it leaves on: a node kept
// from the imprints or the fields is what a ray of the reflections or of the view probes leaving
// the screen meets nothing at — in a room with no sky, black (`reflection.ts`) —, one kept from
// the reflections what their captures and rays never see. Mutants: the reflections' block, or the
// indirect light's box, kept from its imprints and fields again by its isolation (`[box, { shadow:
// true, imprints: true, fields: true }]`), each red isolated; the reflections' block kept from their
// rays alone (`block.visibleInRayTracing = false`), red.
test('a chart keeps no node from the scene a pass it leaves on traces, by default and isolated', async (t) => {
  freshPanels(t)
  for (const chart of CHARTS) {
    const views = { dressed: await dressed(t, chart), isolated: await isolated(t, chart) }
    for (const [view, { world }] of Object.entries(views)) {
      const passes = passesOf(world)
      const reflected = runs(passes.reflections)
      const traced = reflected || runs(passes.indirect)
      world.scene.traverse((node) => {
        const { affectIndirectLighting, affectDistanceFieldLighting } = node
        const { visibleInReflections, visibleInRayTracing } = node
        const kept = [
          ...(traced ? [affectIndirectLighting, affectDistanceFieldLighting] : []),
          ...(reflected ? [visibleInReflections, visibleInRayTracing] : []),
        ]
        const what = `${chart.id}, ${view}: ${node.name || node.type}`
        assert.ok(!kept.includes(false), `${what} is kept from them`)
      })
    }
  }
})

/** What a chart's isolation sets, as `world` reads it: each pass it may keep out (`passesOf`), and
 *  each switch of `LIGHTING_SWITCHES` of every mesh of its scene, in the scene's order. */
function viewOf(world: ChartWorld) {
  const meshes: boolean[][] = []
  world.scene.traverse((node) => {
    if ('isMesh' in node && node.isMesh === true)
      meshes.push(LIGHTING_SWITCHES.map((name) => node[name]))
  })
  return { passes: passesOf(world), meshes }
}

/** That `world` shows the whole engine, as `what` says: every pass at the quality preset's value
 *  (`preset`, a bare world's) and none of them off, every switch of every mesh on. */
function wholeEngine(world: ChartWorld, preset: Passes, what: string) {
  const { passes, meshes } = viewOf(world)
  assert.deepEqual(passes, preset, `${what}: every pass at the preset's value`)
  for (const [name, value] of Object.entries(passes))
    assert.ok(runs(value), `${what}: ${name} runs`)
  assert.ok(meshes.length > 0 && meshes.flat().every(Boolean), `${what}: every mesh in every pass`)
}

// A ghost chart's page shows the whole engine, dressed and its panel laid at its controls' start.
// Mutants: a chart keeping a pass out as it dresses (`world.bloom = { bloomQuality: 'off' }` after
// its `room`), red dressed; `isolation` keeping its passes out whatever it is told (`set[pass] =
// on` as `= true`), or its nodes (`giveBack = on ?` as `true ?`), red with the panel laid; the
// pillar made casting no shadow (`node.castShadow = false` in `pillar`), red.
test('a ghost chart shows every pass by default, every node in each', async (t) => {
  freshPanels(t)
  assert.ok(ISOLABLE.length > 0, 'ghost charts isolate')
  const preset = passesOf(await headlessWorld(t))
  for (const chart of ISOLABLE) {
    const { world, dressed: chartWorld } = await dressed(t, chart)
    wholeEngine(world, preset, `${chart.id}, dressed`)
    controls(chart.controls ?? {}, chartWorld.onChange)
    wholeEngine(world, preset, `${chart.id}, its panel laid`)
  }
})

type ChartNodeOf = Parameters<Parameters<ChartWorld['scene']['traverse']>[0]>[0]

/** What the guard reads of a light. */
type LightRead = { castShadow: boolean; contactShadowLength: number }

/** The lights of `world`'s scene. */
function lightsOf(world: ChartWorld) {
  const lights: LightRead[] = []
  world.scene.traverse((node) => {
    if ('isLight' in node && node.isLight === true) lights.push(node as unknown as LightRead)
  })
  return lights
}

/** Each switch of `LIGHTING_SWITCHES` of every node of `mover`'s tree. */
function presenceOf(mover: ChartNodeOf) {
  const switches: boolean[] = []
  mover.traverse((node) => {
    for (const name of LIGHTING_SWITCHES) switches.push(node[name])
  })
  return switches
}

/** Whether the mover carries its mark into the history the chart judges: its colour seen by it —
 *  the image, the bounce's imprints and fields, the reflections' captures and rays —, its shadow cast
 *  into the maps, its contact shadow cast, or itself, in every pass that lights the room. */
const CARRIES: Record<
  Carrier,
  (mover: ChartNodeOf, history: History | 'every', world: ChartWorld) => boolean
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

// A ghost chart isolated isolates the one history it judges (`Isolation`): every other its world
// could keep is off; its mover carries its mark into it, and casts no shadow into the maps, nor any
// light a contact shadow, unless that is the mark; a mark of colour has no bloom spread its hue
// round it. A chart of every pass at once (`'every'`, a street's case) isolates none and has no
// isolation to turn: it leaves every history on, its mover present in each. Mutants: the temporal
// resolve's chart leaving the reflections on (`'reflections'` out of its isolation's passes), the
// shadow cache's block kept from casting (`block: { shadow: true }` in its `keeps`), the contact
// chart's sun casting no contact shadow (`sunContact: 0`), the bloom left on the temporal resolve's
// chart (`'bloom'` out of its passes), the car's cabin kept from the reflections
// (`cabin.visibleInReflections = false`), the screen trace's chart keeping the view probes out
// (`'indirect'` in its isolation's passes), each red.
test('a chart a ghost proof holds, isolated, isolates one history, its mover carrying its mark into it', async (t) => {
  freshPanels(t)
  let held = 0
  for (const chart of CHARTS) {
    const { world, dressed: chartWorld } = await isolated(t, chart)
    // Held by a ghost proof: the chart says what it isolates (`GhostDressed.isolates`), whatever
    // proof it names itself — a colour bounce names the tint proof it owes. One whose own proof is
    // a ghost proof must say so.
    const isolates = isGhost(chartWorld) ? chartWorld.isolates : undefined
    const named = chart.proof.startsWith('tests/gpu/ghost/')
    assert.ok(isolates || !named, `${chart.id} isolates a history`)
    if (!isGhost(chartWorld) || !isolates) continue
    held++
    const { history, carrier, isolate } = isolates
    const one = history !== 'every'
    assert.equal(ISOLABLE.includes(chart), one, `${chart.id}: an isolated control if one history`)
    assert.equal(isolate !== undefined, one, `${chart.id}: an isolation if one history`)
    const { mover } = chartWorld
    assert.ok(CARRIES[carrier](mover, history, world), `${chart.id}: its mover carries its mark`)
    const passes = passesOf(world)
    if (!one) {
      for (const pass of HISTORIES) assert.ok(runs(passes[pass]), `${chart.id}: ${pass}`)
      continue
    }
    for (const pass of HISTORIES)
      assert.equal(
        runs(passes[pass]),
        RUNS_BY[history].includes(pass),
        `${chart.id}: ${pass} runs only if judged`,
      )
    assert.equal(mover.castShadow, carrier === 'shadow', `${chart.id}: its mover's shadow`)
    const contact = lightsOf(world).some((l) => l.contactShadowLength > 0)
    assert.equal(contact, carrier === 'contactShadow', `${chart.id}: contact shadows`)
    if (carrier === 'colour') assert.equal(world.bloom.bloomQuality, 'off', `${chart.id}: no bloom`)
  }
  assert.ok(held > 0, 'ghost proofs hold charts')
})

// The control switches live, both ways, any number of times: on, the proof's view, the very one a
// proof sets (`Isolation.isolate`); off, the page's again, every pass and every switch as dressed;
// no node made again. Mutants: `keepFrom`'s inverse giving nothing back (`node[name] = held[k]!`
// as `= false`), red off; the player not telling the isolation the control (`turned(key,
// 'isolated')` as `false`), red on.
test('the isolated control keeps the other passes out and gives them back, any number of times', async (t) => {
  freshPanels(t)
  for (const chart of ISOLABLE) {
    const proof = await dressed(t, chart)
    const isolate = isGhost(proof.dressed) ? proof.dressed.isolates?.isolate : undefined
    assert.ok(isolate, `${chart.id} isolates`)
    isolate(true)
    const proofView = viewOf(proof.world)
    const { world, dressed: chartWorld } = await dressed(t, chart)
    const nodes = [...world.scene.children]
    const page = viewOf(world)
    controls(chart.controls ?? {}, chartWorld.onChange)
    for (const round of [1, 2, 3]) {
      pressControl('isolated', true)
      assert.deepEqual(viewOf(world), proofView, `${chart.id}, on ${round}: the proof's view`)
      pressControl('isolated', false)
      assert.deepEqual(viewOf(world), page, `${chart.id}, off ${round}: the page's view`)
    }
    const now = world.scene.children
    assert.ok(
      now.length === nodes.length && now.every((node, k) => node === nodes[k]),
      `${chart.id}: no node made again`,
    )
  }
})

// Mutant: the mark that hides nothing (`colourMark` setting the colour whatever `shown`), red.
test('a ghost chart’s mark hides its signature and shows it again, isolated', async (t) => {
  freshPanels(t)
  for (const chart of CHARTS) {
    const { dressed: chartWorld } = await isolated(t, chart)
    if (!isGhost(chartWorld) || !chartWorld.isolates) continue
    const { mover, isolates } = chartWorld
    const { carrier } = isolates
    // A colour's signature, or the switches the mark turns.
    const read = () =>
      carrier === 'colour'
        ? hueOf(colourOf(mover), chartWorld.signature)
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
