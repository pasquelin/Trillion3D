// A shadowed lamp added after the session's first image, or a lit program the lights' key changed to (a cube capture made), on
// the per-light path: what the path needs is swapped in, never held for. Every image is lit; until the path lands every local light is
// lit by the batched loop — the image the batched configuration draws —, from the image after its landing by the path, the view told
// of the landing. A pipeline the device refuses is said once by name, and the images go on with the batched loop. An image drawn
// meanwhile binds no record of a light drawn alone and encodes no mask. With masks of their own, such an image projects the shadowed
// lights in one pass and the loop reads that mask, never the lighting's stand-in: the lighting tells it can draw them from masks of
// their own (`perLightDraws`) only once their program's per-light pipelines landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'
import { SURFACE_COLOUR_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { createDeferredLighting } from './deferred.ts'
import { recorder } from './recorder.fixture.ts'
import { binds, frameOf, kindsOf, perLightLights } from './perLightFrames.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  takeRefusals,
} from './compileLedger.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The lights' key of the first image: no light takes a shadow. */
const BEFORE = { lobeless: true, unshadowed: true, rectless: true }
/** The key once a shadowed lamp is added: its own program is not compiled; the first image's twin, every code path, serves it. */
const LAMP = { lobeless: true, rectless: true }

/** A lighting whose session showed its first image under `BEFORE`, on a device that refuses the pipelines whose module `refused` names;
 *  how often a landing told the view since that image. */
async function shownLighting(refused?: RegExp) {
  const gpu = fakeDevice(),
    { device } = gpu
  if (refused) {
    const compile = device.createRenderPipelineAsync.bind(device)
    device.createRenderPipelineAsync = async (descriptor) => {
      if (refused.test(descriptor.fragment?.module.label ?? '')) throw new Error('refused')
      return compile(descriptor)
    }
  }
  let told = 0
  const lighting = await createDeferredLighting(device, () => told++)
  const { draw } = recorder(gpu, lighting)
  draw(BEFORE)
  await lighting.settle()
  draw(BEFORE)
  await pipelinesSettled(device)
  await turns(1)
  noteFirstImage(device)
  const since = told
  return { gpu, device, lighting, draw, told: () => told - since }
}

/** One image under the lamp: the frame's entry asks the path (`askPerLightLights`), the image is drawn, then the device answers what it
 *  was asked. Whether the entry or the draw left the frames waiting on the device, what the image drew, and how often the view was
 *  told so far. */
async function image(made: Awaited<ReturnType<typeof shownLighting>>, lights: PerLightLights) {
  made.lighting.askPerLight({ lights: {} as GPUBuffer, ...LAMP }, !lights.mask)
  const entry = pipelinesCompiling(made.device)
  const drawn = frameOf(made.gpu, () => made.draw({ ...LAMP, perLight: lights }))
  const held = entry || pipelinesCompiling(made.device)
  await made.lighting.settle()
  await pipelinesSettled(made.device)
  return { held, ...drawn, told: made.told() }
}

/** Whether an image drew the shadowed lights alone: the one-light local pass, or the per-light draw. */
const drawsAlone = (labels: string[][]) =>
  labels.some((pass) => kindsOf(pass).some((kind) => kind === 'LOCAL_ONE' || kind === 'PER_LIGHT'))

test('a shadowed lamp added after the first image: no image held, each lit, the batched loop until the path lands, the path from the image after', async () => {
  const made = await shownLighting()
  const { packed } = perLightLights(made.gpu)
  const images = []
  for (let k = 0; k < 4; k++) images.push(await image(made, packed))
  assert.deepEqual(
    images.map(({ held }) => held),
    [false, false, false, false],
    'no frame waits on the device',
  )
  assert.deepEqual(
    images.map(({ lit }) => lit),
    [true, true, true, true],
  )
  // The lamp's own program compiles under the twin, the path's pipelines beside it (#1677): one image by the batched loop.
  assert.deepEqual(
    images.map(({ labels }) => drawsAlone(labels)),
    [false, true, true, true],
  )
  assert.deepEqual(
    kindsOf(images[0].labels[0]),
    ['INDIRECT', 'SUN', 'LOCAL'],
    'every local light by the whole loop',
  )
  assert.ok(images[0].told > 1, 'the lamp’s program’s landing and the path’s drew the view again')
})

test('a per-light pipeline the device refuses is said once by name; the images go on lit by the batched loop, none held', async () => {
  const made = await shownLighting(/_LOCAL_ONE_/)
  const { packed } = perLightLights(made.gpu)
  const images = []
  for (let k = 0; k < 4; k++) images.push(await image(made, packed))
  for (const { held, lit, labels } of images) {
    assert.equal(held, false, 'no frame waits on the device')
    assert.equal(lit, true)
    assert.deepEqual(kindsOf(labels[0]), ['INDIRECT', 'SUN', 'LOCAL'])
  }
  const said = takeRefusals(made.device)
  assert.ok(said && said.length > 0, 'the refusal is said')
  assert.ok(
    said.every((label) => /LOCAL_ONE/.test(label)),
    'by the name of the refused pipelines',
  )
  assert.equal(takeRefusals(made.device), undefined, 'once')
})

test('an image drawn while the path compiles binds no record of a light drawn alone, nor its mask, and encodes no mask', async () => {
  const made = await shownLighting()
  const { perLight } = perLightLights(made.gpu)
  const images = []
  for (let k = 0; k < 3; k++) images.push(await image(made, perLight))
  // The path compiles beside the lamp's program (#1677): the first image alone is drawn without it.
  const [{ order, groups }] = images
  assert.deepEqual(order, [`render ${SURFACE_COLOUR_PASS}`], 'no mask encoded')
  assert.equal(binds(groups, perLight.records), false, 'no light record bound')
  assert.equal(binds(groups, perLight.mask!), false, 'no mask of a light read')
  const colour = `render ${SURFACE_COLOUR_PASS}`
  for (const landed of images.slice(1)) {
    assert.deepEqual(landed.order, [colour, 'mask 0', colour, 'mask 1', colour])
    assert.equal(binds(landed.groups, perLight.records), true, 'the path binds them once landed')
  }
})

/** The packed mask the one-pass projection writes, as the lighting binds it (`pagedShadowMapMask`). */
const LOCALS = {} as GPUTextureView

/** One image under the lamp with masks of their own: the frame's entry asks the path for them (`askPerLightLights`, `packed`
 *  false); before the bind the projection reads whether the lights can be drawn from them — their projection compiled and the
 *  program the bind will pick able to (`perLightDraws`), as `projectsOnePass` reads it —: where not, it projects them in one pass
 *  and the lights read its mask (`LOCALS`). Whether it did, and what the image drew. */
async function ownMaskImage(
  made: Awaited<ReturnType<typeof shownLighting>>,
  lights: ReturnType<typeof perLightLights>,
) {
  const direct = { lights: {} as GPUBuffer, ...LAMP }
  made.lighting.askPerLight(direct, false)
  const onePass = !(lights.projected.ready && made.lighting.perLightDraws(direct, false))
  const perLight = onePass ? lights.packed : lights.perLight
  const drawn = frameOf(made.gpu, () =>
    made.draw({ ...LAMP, perLight, pagedShadowMask: onePass ? LOCALS : undefined }),
  )
  await made.lighting.settle()
  await pipelinesSettled(made.device)
  return { onePass, ...drawn }
}

test('masks of their own, a lit key changed: each image the path cannot draw projects the shadowed lights in one pass and binds that mask, never the stand-in', async () => {
  const made = await shownLighting()
  const lights = perLightLights(made.gpu)
  const images = []
  for (let k = 0; k < 4; k++) images.push(await ownMaskImage(made, lights))
  assert.deepEqual(
    images.map(({ onePass }) => onePass),
    [true, false, false, false],
    'one pass while the lamp’s program and its per-light pipelines, beside it, compile',
  )
  assert.deepEqual(
    images.map(({ labels }) => drawsAlone(labels)),
    [false, true, true, true],
    'each light from its own mask once they landed',
  )
  for (const { lit, groups } of images.slice(0, 1)) {
    assert.equal(lit, true)
    assert.equal(binds(groups, LOCALS), true, 'the loop reads the one pass’s mask')
    assert.equal(
      binds(groups, made.lighting.placeholders.pagedShadowMask),
      false,
      'never the stand-in',
    )
  }
})
