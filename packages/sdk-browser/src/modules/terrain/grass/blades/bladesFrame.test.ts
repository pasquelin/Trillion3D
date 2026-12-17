// The blades of an image on the tests' device (`bladesFrame.ts`): the push field, the seeding,
// one render pass of every variety's ranges nearest first into the surfaces — its tufts' cards in
// place of its one-triangle range where it is sown with them —, the depth pyramid and the depth, then
// the pyramid built again over them; a second image makes no bind group and no buffer; nothing drawn
// while a program compiles.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import {
  askBladeDrawPrograms,
  bladeDrawPrograms,
  GRASS_BLADES_DRAW_PASS,
  GRASS_BLADES_SEAL_PASS,
} from './bladePass.ts'
import { bladesSealPyramid, bladesWantTufts, encodeBlades } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { readFileSync } from 'node:fs'
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { BLADE_CARD_RANGE, bladeDrawArgsOffset } from './seedWgsl.ts'

test('an image sows, draws the four ranges nearest first, then the dithered one, into the surfaces, then seals the pyramid', async () => {
  const { store } = grassOn()
  const { fake, device, rt, builds } = session(store)
  await ready(device)
  const encoder = device.createCommandEncoder()
  assert.equal(encodeBlades(rt, device, encoder, camera()), 6)
  const draw = fake.passes.find(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.ok(draw, 'one render pass')
  assert.deepEqual(draw.formats, [
    'rgba16float',
    'rgba16float',
    'r32uint',
    'rgba16float',
    'r32uint',
  ])
  assert.deepEqual(
    draw.colors.map((c) => c?.loadOp),
    ['load', 'load', 'load', 'load', 'clear'],
    'over the surfaces the resolve wrote, their own vectors cleared to none',
  )
  assert.equal(draw.depth?.depthLoadOp, 'load')
  const offsets = commandArgs(draw.commands, 'drawIndirect').map(([, offset]) => offset)
  assert.deepEqual(
    offsets,
    [12, 92, 28, 44, 60, 76],
    'the nearest range first, its top, the dithered last',
  )
  const entries = commandArgs(draw.commands, 'setPipeline').map(
    ([p]) => (p as { label?: string }).label,
  )
  assert.deepEqual(entries.length, 6)
  assert.match(String(entries[1]), /top$/)
  assert.match(String(entries[4]), /^.* 3$/)
  assert.match(String(entries[5]), /dithered$/)
  assert.ok(fake.computePasses.some(({ label }) => label === GRASS_BLADES_SEAL_PASS))
  assert.deepEqual(builds, ['pyramid over depth'], 'the culling pyramid built again over the depth')
})

test('a variety with tuftCards draws its cards in place of its one-triangle range; one without, none', async () => {
  const drawn = async (tuftCards: boolean) => {
    const { store, entry } = grassOn()
    entry.variety = { ...entry.variety, tuftCards }
    const { fake, device, rt } = session(store)
    await ready(device)
    assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 6)
    const draw = fake.passes.find(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
    return {
      offsets: commandArgs(draw.commands, 'drawIndirect').map(([, offset]) => offset),
      pipelines: commandArgs(draw.commands, 'setPipeline').map(
        ([p]) => (p as { label?: string }).label,
      ),
    }
  }
  const off = await drawn(false)
  assert.deepEqual(off.offsets, [12, 92, 28, 44, 60, 76], 'the one-triangle range, no card')
  assert.ok(!off.pipelines.some((label) => /tufts/.test(String(label))), 'no tufts pipeline set')
  const on = await drawn(true)
  assert.deepEqual(
    on.offsets,
    [12, 92, 28, 44, bladeDrawArgsOffset(BLADE_CARD_RANGE), 76],
    'the cards after the farthest, before the dithered range',
  )
  assert.equal(on.pipelines.length, 6)
  assert.match(String(on.pipelines[4]), /tufts$/)
  assert.match(String(on.pipelines[5]), /dithered$/)
})

test('no variety sown with tufts: the blades wait for no tufts pipeline; one sown with them alone waits for its own', async () => {
  const { store, entry } = grassOn()
  const { fake, device, rt, clock } = session(store)
  const programs = bladeDrawPrograms(device),
    cards = programs.ranges[BLADE_CARD_RANGE]!,
    stillCards = programs.stillRanges[BLADE_CARD_RANGE]!
  // Every program the blades bind made but the tufts' own.
  await ready(device, false)
  askBladeDrawPrograms(device, bladesWantTufts(rt))
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 6)
  assert.ok(!cards.pending && !cards.ready, 'the tufts’ pipeline never asked')
  assert.ok(!stillCards.pending && !stillCards.ready)
  // A second variety sown with tufts: the first drawn at once, the second once its pipeline lands.
  store.entries.push({ ...entry, variety: { ...entry.variety, tuftCards: true } })
  store.revision++
  assert.equal(bladesWantTufts(rt), true)
  clock[0] += 1 / 60
  nextImage(rt)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 6)
  assert.ok(cards.pending, 'asked by the image that sows tufts')
  const draw = fake.passes.findLast(({ label }) => label === GRASS_BLADES_DRAW_PASS)!
  assert.ok(
    !commandArgs(draw.commands, 'setPipeline').some(([p]) =>
      /tufts/.test(String((p as { label?: string }).label)),
    ),
  )
  await cards.prepare()
  clock[0] += 1 / 60
  nextImage(rt)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 12)
})

test('a second image makes no bind group, no buffer and no texture', async () => {
  const { store } = grassOn()
  const { fake, device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(fake.bindGroups.length, groups, 'no bind group')
  assert.equal(fake.buffers.length, buffers, 'no buffer')
})

test('nothing is drawn while a program compiles, nor with no thin layer to write', async () => {
  const { store } = grassOn()
  const { fake, device, rt } = session(store)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
  assert.ok(!fake.passes.some(({ label }) => label === GRASS_BLADES_DRAW_PASS))
  await ready(device)
  ;(rt.gpu.surfaces as { hasSubsurface: boolean }).hasSubsurface = false
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 0)
})

// The kit device reads the noise's file at once, so its landing is not seen here
// (`gpu/noise/blueNoiseLanding.test.ts` holds it back): blades growing ask it at the frame's entry
// through the runtime, as every pass that cuts by it does, whose landing draws a held view again.
test('blades growing ask the blue noise their fifth range and their tufts are cut by, through the runtime', () => {
  const entry = readFileSync(
    new URL('../../../../frame/loop/framePipelines.ts', import.meta.url),
    'utf8',
  )
  const pass = readFileSync(new URL('./bladePass.ts', import.meta.url), 'utf8')
  assert.match(entry, /\|\| grassBladesWanted\(rt\)\)\s*askDeviceNoise\(rt, device\)/)
  assert.doesNotMatch(pass, /blueNoiseNow\(/, 'no ask the runtime is not told of')
})

test('the blades seal the trace layers the visibility passes left them, where they say they seal', async () => {
  const { store } = grassOn()
  const { device, rt, builds } = session(store)
  assert.equal(bladesSealPyramid(rt), false, 'the seal still compiling: the visibility builds them')
  await ready(device)
  assert.equal(bladesSealPyramid(rt), true)
  // Reflections on: the trace layers owed, built by the seal over the depth that holds the blades.
  ;(rt.gpu as { reflection: unknown }).reflection = {}
  rt.run.hizTraceOwed = true
  encodeBlades(rt, device, device.createCommandEncoder(), camera())
  assert.deepEqual(builds, ['full over depth'])
  assert.equal(rt.run.hizTraceOwed, false, 'built: none left to build after the point')
  // A view that draws no lit image draws no blade: no seal said.
  rt.run.diagnostic = 'albedo' as never
  assert.equal(bladesSealPyramid(rt), false)
})

// A view that sows no blade — the world's grass density at nothing here — says its seal at its
// first image alone, so the visibility passes then build the trace layers once, never left owed for
// a second build after the seal's point; sowing again, it seals from the image after.
test('a view that sows no blade says no seal: the trace layers built once an image', async () => {
  const { store, entry } = grassOn()
  entry.variety = { ...entry.variety, enableDensityScaling: true }
  const { device, rt, clock, builds } = session(store)
  await ready(device)
  ;(rt.gpu as { reflection: unknown }).reflection = {}
  const density = (scale: number) => {
    ;(rt.context as { grassDensityScale: number }).grassDensityScale = scale
    settingsWritten(rt.context)
  }
  const cam = camera()
  const image = () => {
    clock[0] += 1 / 60
    nextImage(rt)
    // As the visibility passes leave them (`encodeWebgpuVisibilityPasses`).
    rt.run.hizTraceOwed = bladesSealPyramid(rt)
    const drawn = encodeBlades(rt, device, device.createCommandEncoder(), cam)
    return { drawn, owed: rt.run.hizTraceOwed }
  }
  density(0)
  assert.deepEqual(image(), { drawn: 0, owed: true }, 'the first image: said, none sown')
  for (let k = 0; k < 3; k++)
    assert.deepEqual(image(), { drawn: 0, owed: false }, `image ${k}: none said, none owed`)
  assert.deepEqual(builds, [], 'no seal')
  density(1)
  assert.deepEqual(image(), { drawn: 6, owed: false }, 'sown again: sealed over the built layers')
  assert.equal(bladesSealPyramid(rt), true, 'and said from the next image')
})
