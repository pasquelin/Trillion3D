// The blades' shadows of an image (`shadowFrame.ts`): the varieties sown planned from the world's
// settings and their changes told before the maps read them — the static layer once, the dynamic
// one about the eye while the wind sways —; cast at the cleared pages with nothing made again from
// an image to the next; a variety that casts none, or is sown no more, casts nothing; all let go
// with the view.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { createPagedShadowResources } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { checkedGrass, type CheckedBlades } from '../grassOptions.ts'
import type { GrassBladesEntry } from '../bladesStore.ts'
import { ensureGroundClipmap } from './groundClipmap.ts'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { createBladeSeedValues } from './seed.ts'
import {
  encodeBladeShadowsAt,
  noteBladeShadows,
  releaseBladeShadowFrameView,
  type BladeShadowSown,
} from './shadowFrame.ts'
import { bladeShadowPrograms, bladeShadowBytes, GRASS_BLADES_SHADOW_PASS } from './shadowPass.ts'

const varietyOf = (blades: Record<string, unknown> = {}, fields: Record<string, unknown> = {}) =>
  checkedGrass({ layer: 'grass', varieties: [{ blades, ...fields } as never] }, [
    { name: 'rock' },
    { name: 'grass' },
  ]).blades[0] as CheckedBlades

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

async function kit(context: Record<string, unknown> = {}, ready = true) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice,
    gpu = {}
  const programs = bladeShadowPrograms(device)
  if (ready)
    await Promise.all(
      [programs.moving, programs.still, programs.args, programs.sow].map((s) => s.prepare()),
    )
  const boxes: { moving: boolean }[] = []
  const rt = {
    gpu,
    context,
    lights: {
      changes: {
        worldChanged: (_lo: ArrayLike<number>, _hi: ArrayLike<number>, moving = false) =>
          void boxes.push({ moving }),
      },
    },
  } as unknown as WebgpuPagesRuntime
  const data = hillsTerrain()
  const entry = {
    land: { matrixWorld: { elements: IDENTITY } },
    samples: data,
    layer: 1,
    grass: 'meadow',
    variety: varietyOf(),
    pushers: {},
  } as unknown as GrassBladesEntry
  const sown: BladeShadowSown = {
    entry,
    values: createBladeSeedValues(),
    draw: device.createBuffer({ size: 512, usage: GPUBufferUsage.UNIFORM }),
    ground: ensureGroundClipmap(device, data, 1, gpu),
  }
  const image = {
    wind: device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM }),
    field: ensurePushField(device, gpu),
  }
  const res = createPagedShadowResources(device, {
    coverMode: 'suns',
    fullMapCapacity: 7,
    poolPages: 512,
  })
  return { fake, device, rt, entry, sown, image, res, boxes }
}

const GROUND = () => [-3, 9] as const
const EYE = [10, 2, 10]

test('a sown variety casts at the cleared pages, its static layer told once, nothing made again', async () => {
  const { fake, device, rt, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.deepEqual(boxes, [{ moving: false }], 'still air: the static layer, once')
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  const groups = fake.bindGroups.length,
    buffers = fake.buffers.length
  for (let image2 = 0; image2 < 5; image2++) {
    noteBladeShadows(rt, [10 + image2, 2, 10], [sown], 1, GROUND, true, false, image)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  }
  assert.equal(boxes.length, 1, 'a still meadow tells nothing more')
  assert.equal(fake.bindGroups.length, groups)
  assert.equal(fake.buffers.length, buffers)
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    6,
  )
  assert.equal(releaseBladeShadowFrameView(rt.gpu), true)
  assert.equal(bladeShadowBytes(rt.gpu), 0)
})

test('the wind sways the blades: the dynamic layer about the eye at every image, never the static', async () => {
  const { device, rt, sown, image, res, boxes } = await kit({ windSpeed: 6, windGustStrength: 0.5 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, false, false, image)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false, true],
  )
  boxes.length = 0
  for (let k = 0; k < 10; k++) {
    noteBladeShadows(rt, [10 + k, 2, 10], [sown], 1, GROUND, false, false, image)
    encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  }
  assert.ok(boxes.length === 10 && boxes.every((b) => b.moving), 'the wind stales no static page')
  // The world's clock paused: the blades stand still, their shadows drawn still once.
  boxes.length = 0
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.deepEqual(
    boxes.map((b) => b.moving),
    [false],
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('castShadow false casts nothing; a variety sown no more is drawn out of its pages once', async () => {
  const { fake, device, rt, entry, sown, image, res, boxes } = await kit()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  const passes = () =>
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length
  const before = passes()
  boxes.length = 0
  // The variety's fields replaced with a cast turned off: told once, cast no more.
  entry.variety = varietyOf({}, { castShadow: false })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(passes(), before)
  assert.deepEqual(boxes, [{ moving: false }])
  assert.equal(bladeShadowBytes(rt.gpu), 0, 'its lists let go')
  // A grass's shadows scaled to none: the same.
  entry.variety = varietyOf()
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res)
  boxes.length = 0
  // Sown no more: its pages drawn again without it, once.
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, false, image)
  noteBladeShadows(rt, EYE, [], 0, GROUND, true, false, image)
  assert.deepEqual(boxes, [{ moving: false }])
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  releaseBladeShadowFrameView(rt.gpu)
})

test('a world whose shadow distance is scaled to none casts nothing', async () => {
  const { fake, device, rt, sown, image, res } = await kit({ grassShadowDistanceScale: 0 })
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  assert.equal(
    fake.computePasses.filter(({ label }) => label === GRASS_BLADES_SHADOW_PASS).length,
    0,
  )
  releaseBladeShadowFrameView(rt.gpu)
})

test('an image whose programs still compile tells the static layer again until one casts', async () => {
  const { device, rt, sown, image, res, boxes } = await kit({}, false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), false)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.deepEqual(
    boxes,
    [{ moving: false }, { moving: false }],
    'told again: the pages drawn then',
  )
  const programs = bladeShadowPrograms(device)
  await Promise.all(
    [programs.moving, programs.still, programs.args, programs.sow].map((s) => s.prepare()),
  )
  assert.equal(encodeBladeShadowsAt(rt, device, device.createCommandEncoder(), res), true)
  noteBladeShadows(rt, EYE, [sown], 1, GROUND, true, false, image)
  assert.equal(boxes.length, 2, 'cast: nothing more')
  releaseBladeShadowFrameView(rt.gpu)
})
