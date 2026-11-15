// What a chart keeps of its world for the passes it judges (`Isolation`): no node kept from the
// scene a pass it leaves on traces; a ghost chart isolating the one history it judges, its mover
// carrying its mark into it — or every history at once, its mover present in each —; and its mark
// hiding its signature and showing it again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CHARTS } from './index.ts'
import { isGhost, type Carrier, type History } from './chart.ts'
import { bloomOf } from './room.ts'
import { dressed } from './charts.fixture.ts'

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
  mover.traverse((node) => {
    for (const name of LIGHTING_SWITCHES) switches.push(node[name])
  })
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
