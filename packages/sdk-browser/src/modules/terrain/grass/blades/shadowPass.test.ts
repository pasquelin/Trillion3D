// The blades' shadows on the tests' device (`shadowPass.ts`): one compute pass a variety that
// casts — the moving pages listed, the still ones, the cells' dispatch, the cells indirect —, none
// for a variety that casts none; a second image makes no buffer and no group; the lists let go by
// the sweep, with the view, and at once on a replaced device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { GRASS_BLADES_SHADOW_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commandArgs } from '../../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { bladeListsBytes, releaseBladeListsView, sweepBladeLists } from './bladeLists.ts'
import { pushReadGroup } from './pushPass.ts'
import { createBladeSeedValues } from './seed.ts'
import { collectUntil } from '../../../../../../sdk-core/src/runtime/collect.fixture.ts'
import {
  BLADE_SHADOW_LISTS_BYTES,
  bladeShadowCastOf,
  bladeShadowCasts,
  bladeShadowRecordsBytes,
  bladeShadowPrograms,
  encodeBladeShadows,
  ensureBladeShadowLists,
  releaseBladeShadowDispatch,
  type BladeShadowVariety,
} from './shadowPass.ts'
import { BLADE_SHADOW, BLADE_SHADOW_PHASE_FAR, BLADE_SHADOW_PHASE_NEAR } from './shadowWgsl.ts'

/** A device with the shadows' programs made, the maps' resources and a variety's inputs on it. */
async function kit(lastLevel = 11) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  const programs = bladeShadowPrograms(device)
  await Promise.all(programs.stages.map((s) => s.prepare()))
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  const variety: BladeShadowVariety = {
    values: createBladeSeedValues(),
    draw: device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM }),
    ground: ensureGroundClipmap(device, hillsTerrain(), 1, gpu),
    shadow: {
      ...{ eye: [10, 2, 10], windLevel: 9, lastLevel, reach: 0.6, cached: true },
      ...{ distance: 30, still: [0, 0] },
    },
  }
  const image = {
    wind: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM }),
    field: ensurePushField(device, gpu),
  }
  return { fake, device, gpu, res, variety, image, key: {} }
}

test('one compute pass casts a variety: the pages decided, admitted and listed, the dispatch, the cells indirect', async () => {
  const { fake, device, gpu, res, variety, image, key } = await kit()
  const encoder = device.createCommandEncoder()
  assert.equal(encodeBladeShadows(device, encoder, gpu, res, image, [{ key, variety }], 1), true)
  const passes = fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS)
  assert.equal(passes.length, 1)
  const pass = passes[0]!
  const pipelines = commandArgs(pass.commands, 'setPipeline').map(
    ([p]) => (p as { entryPoint: string }).entryPoint,
  )
  // The phases' dispatch, the pages' nine phases (`BLADE_SHADOW_PHASE_*`), then the cells' dispatch
  // and the cells.
  assert.deepEqual(pipelines, [
    'bladeShadowPagesArgs',
    ...Array<string>(9).fill('bladeShadowPages'),
    'bladeShadowArgs',
    'bladeShadowCells',
  ])
  const lists = ensureBladeShadowLists(device, gpu, key)
  // Each phase dispatched from the pages the image clears (a thread each, none at none), the cells
  // from the items listed; the two dispatches written by a thread each.
  const phasesArgs = phasesArgsOf(fake)
  assert.deepEqual(commandArgs(pass.commands, 'dispatchWorkgroupsIndirect'), [
    ...Array.from({ length: 9 }, () => [phasesArgs, 0]),
    [lists.counters, 4],
  ])
  assert.deepEqual(commandArgs(pass.commands, 'dispatchWorkgroups'), [[1], [1]])
  // A second image binds the same groups and makes no buffer.
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  encodeBladeShadows(device, device.createCommandEncoder(), gpu, res, image, [{ key, variety }], 1)
  // Its uniform says it is the variety's second cast in the view: the maps drawn uncached counted
  // first at the first are counted last at this one.
  assert.equal(lists.shade.words.u[BLADE_SHADOW.at.turn], 1)
  assert.equal(fake.bindGroups.length, groups)
  assert.equal(fake.buffers.length, buffers)
  // The pool's pages' records beside the lists, a word a page.
  const held = BLADE_SHADOW_LISTS_BYTES + bladeShadowRecordsBytes(res.layout.poolPages)
  assert.equal(bladeListsBytes(gpu), held)
  assert.equal(releaseBladeListsView(gpu), true)
  assert.equal(bladeListsBytes(gpu), 0)
})

test('a variety that casts no shadow encodes nothing and holds nothing', async () => {
  const { fake, device, gpu, res, variety, image, key } = await kit(-1)
  assert.equal(
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      1,
    ),
    false,
  )
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    0,
  )
  assert.equal(bladeListsBytes(gpu), 0)
})

test("a variety's lists not cast at an image are let go by the sweep, all with the view", async () => {
  const { fake, device, gpu, res, variety, image, key } = await kit()
  encodeBladeShadows(device, device.createCommandEncoder(), gpu, res, image, [{ key, variety }], 1)
  const lists = ensureBladeShadowLists(device, gpu, key)
  sweepBladeLists(gpu)
  assert.equal(
    bladeListsBytes(gpu),
    BLADE_SHADOW_LISTS_BYTES + bladeShadowRecordsBytes(res.layout.poolPages),
    'cast at the image: kept',
  )
  // An image that casts it no more: retired with the image that may name it.
  sweepBladeLists(gpu)
  assert.equal(bladeListsBytes(gpu), 0)
  assert.notEqual(ensureBladeShadowLists(device, gpu, key), lists, 'cast again, made anew')
  assert.ok(
    !fake.destroyed.includes(lists.items as never),
    'retired, not destroyed under the image',
  )
  releaseBladeListsView(gpu)
})

test('the counters say the image that wrote them: stamped where the pass runs, left where it does not, read without keeping them', async () => {
  const { device, gpu, res, variety, image, key } = await kit()
  const encode = (count: number) =>
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      count,
    )
  let before = bladeShadowCasts()
  encode(1)
  assert.ok(bladeShadowCastOf(gpu, key)!.castAt > before, 'written at this image')
  // An image that casts none: the counters hold the image before's, and say so.
  before = bladeShadowCasts()
  encode(0)
  assert.ok(bladeShadowCastOf(gpu, key)!.castAt <= before, "the image before's")
  // A read asks nothing: the sweep lets the lists go as if none had read them.
  sweepBladeLists(gpu)
  sweepBladeLists(gpu)
  assert.equal(bladeShadowCastOf(gpu, key), undefined)
  releaseBladeListsView(gpu)
})

test('lists made on a replaced device are destroyed at once and made again', async () => {
  const { fake, device, gpu, key } = await kit()
  const first = ensureBladeShadowLists(device, gpu, key)
  const next = fakeDevice().device as unknown as GPUDevice
  const lists = ensureBladeShadowLists(next, gpu, key)
  assert.notEqual(lists, first)
  for (const buffer of [first.seed.buffer, first.shade.buffer, first.items, first.counters])
    assert.ok(fake.destroyed.includes(buffer as never), buffer.label)
  releaseBladeListsView(gpu)
})

test("the pages' dispatch of a replaced device is destroyed at once, and made again at the next cast", async () => {
  const { fake, device, gpu, res, variety, image, key } = await kit()
  const cast = () =>
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      1,
    )
  assert.equal(releaseBladeShadowDispatch(device, true), false, 'none made yet')
  cast()
  const first = phasesArgsOf(fake)
  assert.equal(releaseBladeShadowDispatch(device, true), true)
  assert.ok(fake.destroyed.includes(first as never), 'destroyed now')
  assert.equal(releaseBladeShadowDispatch(device, true), false, 'forgotten')
  cast()
  const dispatches = fake.buffers.filter(({ label }) => label?.endsWith("shadow pages' dispatch"))
  assert.equal(dispatches.length, 2, 'made again')
  releaseBladeShadowDispatch(device, true)
  releaseBladeListsView(gpu)
})

test('an image of shadows names none of its maps, varieties nor image once cast', async () => {
  const { device, gpu, key } = await kit()
  // The maps, the variety and the image made apart, held by nothing of the test once cast.
  const held = await (async () => {
    const { res, variety, image } = await kit()
    encodeBladeShadows(
      device,
      device.createCommandEncoder(),
      gpu,
      res,
      image,
      [{ key, variety }],
      1,
    )
    return [new WeakRef(res), new WeakRef(variety), new WeakRef(image)]
  })()
  releaseBladeListsView(gpu)
  assert.ok(await collectUntil(() => held.every((ref) => !ref.deref())), 'let go')
})

test("the cells read the push field through its own group, the blades' raster's", async () => {
  const { device, gpu, res, variety, image, key, fake } = await kit()
  encodeBladeShadows(device, device.createCommandEncoder(), gpu, res, image, [{ key, variety }], 1)
  const pass = fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).at(-1)!
  const groups = commandArgs(pass.commands, 'setBindGroup').filter(([at]) => at === 1)
  assert.equal(groups.at(-1)![1], pushReadGroup(image.field))
})

/** The phases' dispatch the shadows' passes of `fake` write (`bladeShadowPagesArgs`). */
const phasesArgsOf = (fake: ReturnType<typeof fakeDevice>) =>
  fake.buffers.find(({ label }) => label?.endsWith("shadow pages' dispatch"))!

/** The phases (`BLADE_SHADOW_PHASE`) the shadows' passes of `fake` dispatched, in their order. */
const phasesOf = (fake: ReturnType<typeof fakeDevice>) =>
  fake.computePasses
    .filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS)
    .flatMap(({ commands }) => commandArgs(commands, 'setPipeline'))
    .map(([p]) => p as { entryPoint: string; constants?: Record<string, number> })
    .filter(({ entryPoint }) => entryPoint === 'bladeShadowPages')
    .map(({ constants }) => constants!.BLADE_SHADOW_PHASE!)

test('a variety neither the wind nor the push moves dispatches no admission: no page asks to move', async () => {
  const admission = [BLADE_SHADOW_PHASE_NEAR, BLADE_SHADOW_PHASE_FAR]
  for (const [windLevel, pushLevel, admitted] of [
    [9, undefined, true],
    [-1, undefined, false],
    [0, -1, false],
    [-1, 4, true],
    [1, 0, true],
  ] as const) {
    const { fake, device, gpu, res, variety, image, key } = await kit()
    const shadow = { ...variety.shadow, windLevel, pushLevel }
    const encoder = device.createCommandEncoder()
    encodeBladeShadows(
      device,
      encoder,
      gpu,
      res,
      image,
      [{ key, variety: { ...variety, shadow } }],
      1,
    )
    const phases = phasesOf(fake)
    assert.equal(phases.length, admitted ? 9 : 7, `wind ${windLevel}, push ${pushLevel}`)
    for (const phase of admission) assert.equal(phases.includes(phase), admitted)
    releaseBladeListsView(gpu)
  }
})

test("the varieties' counters are emptied first, then one pass casts them all", async () => {
  const { fake, device, gpu, res, variety, image } = await kit()
  const a = {},
    b = {},
    none = {}
  const still = { ...variety, shadow: { ...variety.shadow, lastLevel: -1 } }
  const commands = fake.commands.length
  const encoder = device.createCommandEncoder()
  const cast = [
    { key: a, variety },
    { key: none, variety: still },
    { key: b, variety },
  ]
  assert.equal(encodeBladeShadows(device, encoder, gpu, res, image, cast, 3), true)
  assert.deepEqual(fake.commands.slice(commands), [
    'clear',
    'clear',
    `compute ${GRASS_BLADES_SHADOW_PASS}`,
  ])
  const cleared = fake.clears.slice(-2).map(({ buffer }) => buffer)
  const [listsA, listsB] = [a, b].map((key) => ensureBladeShadowLists(device, gpu, key))
  assert.deepEqual(cleared, [listsA!.counters, listsB!.counters])
  // The phases' dispatch written once, each variety's phases dispatched from it, its cells from its
  // own counters, in its order.
  const pass = fake.computePasses.at(-1)!
  const phasesArgs = phasesArgsOf(fake)
  const from = commandArgs(pass.commands, 'dispatchWorkgroupsIndirect').map(([buffer]) => buffer)
  assert.deepEqual(from, [
    ...Array.from({ length: 9 }, () => phasesArgs),
    listsA!.counters,
    ...Array.from({ length: 9 }, () => phasesArgs),
    listsB!.counters,
  ])
  const entries = commandArgs(pass.commands, 'setPipeline').map(
    ([p]) => (p as { entryPoint: string }).entryPoint,
  )
  assert.equal(entries.filter((e) => e === 'bladeShadowPagesArgs').length, 1)
  assert.equal(entries[0], 'bladeShadowPagesArgs')
  assert.equal(bladeShadowCastOf(gpu, none), undefined, 'a variety that casts none holds nothing')
  releaseBladeListsView(gpu)
})
