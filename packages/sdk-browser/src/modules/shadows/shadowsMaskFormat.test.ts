// The one pass's mask format changed alone (`shadowOnePassProjectionMaxLightsPerPixel` from 16 to 8,
// `rg32uint` to `r32uint`), which makes no set again, after the first image: while the pipelines of
// the new format compile — the projection's, and the denoise's where the local lights' masks are
// filtered —, the frames plan with the count of the format compiled (`followMaskLights`,
// `planMapSettings`) — every image drawn at once, every light shadowed, every mask denoised —, and the
// image after the last landing swaps the format and its pipelines together, once. Red where the
// planned format moved at once: the frames planned over a projection whose pipelines compiled, and
// drew no shadow until they landed; and red where the projection's landing alone swapped it: the
// local lights' masks went undenoised until the denoise of the new format landed.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  PAGED_SHADOW_DENOISE_PASS,
  PAGED_SHADOW_DENOISE_TILES_PASS,
  PAGED_SHADOW_SUN_DISKS_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { onePassMaskFormat } from '../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { heard, shadowedLights, type Session } from './shadowedWorld.fixture.ts'
import { levelThree } from './shadowsSetMove.fixture.ts'
import {
  localsPipeline,
  pipelinesFor,
  sunDisksPass,
} from './pagedShadow/projection/projectionPipelines.ts'
import { denoiseStages, penumbraStages } from './pagedShadow/denoise/denoisePass.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

/** Whether the denoise's kernels over the mask `format` of `session` are compiled. */
const denoiseReady = ({ rt }: Session, format: Parameters<typeof denoiseStages>[1]) =>
  denoiseStages(rt.gpu.device!, format).every((stage) => stage.ready)

/** The images of `session` while the set `held` stays, each checked drawn at once with its `lights`
 *  shadowed, the count each was planned with pushed into `planned`; with `denoised`, the denoise of
 *  each image's planned format compiled. */
function imagesOf(
  session: Session,
  held: { state: { maps: { shadows: { shadowOnePassProjectionMaxLightsPerPixel: number } } } },
  lights: number,
  denoised = false,
) {
  const { rt } = session
  const planned: number[] = []
  const image = async (at: number) => {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + at * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, `image ${at} drawn at once`)
    assert.equal(rt.lights.pagedShadow, held, 'no set made again')
    assert.equal(shadowedLights(session), lights, `image ${at}: every light keeps its shadow`)
    const count = held.state.maps.shadows.shadowOnePassProjectionMaxLightsPerPixel
    planned.push(count)
    if (denoised) assert.ok(denoiseReady(session, onePassMaskFormat(count)), `image ${at} denoised`)
  }
  return { planned, image }
}

/** A session of three levels (`levelThree` of `settings` and `apart`) whose lights take a shadow,
 *  their count, and the local lights' projection of the narrow mask format, never asked at 16 lights
 *  a pixel. */
async function narrowOf(
  t: TestContext,
  settings?: Record<string, unknown>,
  apart?: (label: string) => boolean,
) {
  const three = await levelThree(t, settings, apart)
  const { session, held } = three
  const lights = shadowedLights(session)
  assert.ok(lights > 0, 'lights shadowed before the change')
  const device = session.rt.gpu.device!
  const narrow = localsPipeline(pipelinesFor(device, held.res.layout), 'r32uint').pipeline
  assert.equal(narrow.ready, false, 'the narrow projection, never asked at 16 lights a pixel')
  return { ...three, lights, narrow }
}

test('a mask format changed alone keeps every light shadowed on every image while its pipelines compile, and swaps once they landed', async (t) => {
  const { session, held, hold, land, lights, narrow } = await narrowOf(t)
  const { rt } = session
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  const causes = heard(session)
  const { planned, image } = imagesOf(session, held, lights)
  for (let at = 0; at < 3; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16], 'the format compiled, while the narrow one compiles')
  land()
  await stepUntil(() => causes.includes(CAUSE.programLanded), 200, turn)
  assert.equal(narrow.ready, true, 'swapped in ahead, its landing told')
  for (let at = 3; at < 5; at++) await image(at)
  assert.deepEqual(
    planned,
    [16, 16, 16, 8, 8],
    'the format swapped once, in the image after the landing',
  )
})

/** The narrow mask's denoise kernels, by their labels: its filter and its tile pass. */
const narrowDenoise = (label: string) =>
  [PAGED_SHADOW_DENOISE_PASS, PAGED_SHADOW_DENOISE_TILES_PASS].some((pass) =>
    label.startsWith(`${pass}.r32uint`),
  )

test('a mask format changed alone waits for its denoise as well as its projection: every image planned in a format denoised', async (t) => {
  // The local lights' masks filtered (`shadowRayCountLocal`, the denoise on by default), the narrow
  // format's denoise held apart from the projection's compiles.
  const { session, held, hold, land, landApart, lights, narrow } = await narrowOf(
    t,
    { shadowRayCountLocal: 2 },
    narrowDenoise,
  )
  const { rt } = session
  assert.equal(denoiseReady(session, 'r32uint'), false, 'nor the narrow denoise')
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  const { planned, image } = imagesOf(session, held, lights, true)
  for (let at = 0; at < 2; at++) await image(at)
  land()
  await stepUntil(() => narrow.ready, 200, turn)
  assert.equal(narrow.ready, true, 'the projection landed')
  assert.equal(denoiseReady(session, 'r32uint'), false, 'the denoise held')
  for (let at = 2; at < 5; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16, 16, 16], 'no swap while its denoise compiles')
  landApart()
  await stepUntil(() => denoiseReady(session, 'r32uint'), 200, turn)
  assert.equal(denoiseReady(session, 'r32uint'), true, 'the denoise asked ahead, landed')
  for (let at = 5; at < 7; at++) await image(at)
  assert.deepEqual(
    planned,
    [16, 16, 16, 16, 16, 8, 8],
    'the format swapped once, in the image after the last landing',
  )
})

test('the rays of a kind of light turned on while the world runs wait for the filter of their grain: no image traces them unfiltered', async (t) => {
  for (const [count, kind] of [
    ['shadowRayCountDirectional', 'sun'],
    ['shadowRayCountLocal', 'light'],
  ] as const) {
    const { session, held, hold, land } = await levelThree(t)
    const lights = shadowedLights(session)
    assert.equal(denoiseReady(session, kind), false, `${kind}: no ray, no filter compiled`)
    hold()
    Object.assign(session.rt.context, { [count]: 1 })
    const { image } = imagesOf(session, held, lights)
    for (let at = 0; at < 3; at++) {
      await image(at)
      assert.equal(
        held.state.maps.shadows[count],
        0,
        `${kind}, image ${at}: no ray while its filter compiles`,
      )
    }
    land()
    await stepUntil(() => denoiseReady(session, kind), 200, turn)
    assert.equal(denoiseReady(session, kind), true, `${kind}: the filter asked ahead`)
    await image(3)
    assert.equal(held.state.maps.shadows[count], 1, `${kind}: its rays with it`)
  }
})

/** Whether the pass of the suns' disks over the maps of `layout`, and the kernels that list its tiles, are compiled. */
const disksReady = ({ rt }: Session, layout: Parameters<typeof pipelinesFor>[1]) =>
  [
    sunDisksPass(pipelinesFor(rt.gpu.device!, layout), 'opaque').pipeline,
    ...penumbraStages(rt.gpu.device!),
  ].every((stage) => stage.ready)

test('the suns’ rays turned off while the world runs are kept until the pass of their disks is compiled: no image draws a penumbra hard', async (t) => {
  const { session, held, hold, land } = await levelThree(t, { shadowRayCountDirectional: 1 })
  const lights = shadowedLights(session)
  const layout = held.res.layout
  assert.equal(disksReady(session, layout), false, 'suns of rays: no disk read')
  hold()
  Object.assign(session.rt.context, { shadowRayCountDirectional: 0 })
  const { image } = imagesOf(session, held, lights)
  for (let at = 0; at < 3; at++) {
    await image(at)
    assert.equal(held.state.maps.shadows.shadowRayCountDirectional, 1, `image ${at}: its ray kept`)
  }
  land()
  await stepUntil(() => disksReady(session, layout), 200, turn)
  assert.equal(disksReady(session, layout), true, 'the disks asked ahead')
  await image(3)
  assert.equal(held.state.maps.shadows.shadowRayCountDirectional, 0, 'the disks in their place')
})

test('a setting changed while a count of the mask waits for its pipelines is planned at once', async (t) => {
  const { session, held, hold } = await levelThree(t)
  const lights = shadowedLights(session)
  hold()
  Object.assign(session.rt.context, { shadowRayCountDirectional: 1 })
  const { image } = imagesOf(session, held, lights)
  await image(0)
  assert.notEqual(held.state.maps.shadows.shadowSamplesPerRayLocal, 3)
  Object.assign(session.rt.context, { shadowSamplesPerRayLocal: 3 })
  await image(1)
  assert.equal(held.state.maps.shadows.shadowRayCountDirectional, 0, 'its filter compiles')
  assert.equal(held.state.maps.shadows.shadowSamplesPerRayLocal, 3)
})

test('a set made again waits for the pass of its suns’ disks: no image of it draws a penumbra hard', async (t) => {
  const disks = (label: string) => label.startsWith(PAGED_SHADOW_SUN_DISKS_PASS)
  const before = { shadowPrefilteredDistant: false }
  const { session, held, hold, land, landApart } = await levelThree(t, before, disks)
  const { rt } = session
  hold()
  // Another program of the projection, its disks' pass among them.
  Object.assign(rt.context, { shadowPrefilteredDistant: true })
  const image = async (at: number) => {
    session.backend.render(cameraAt(0.12 + at * 0.02, 5))
    await turn()
  }
  for (let at = 0; at < 2; at++) await image(at)
  land()
  for (let at = 2; at < 8; at++) {
    await image(at)
    assert.ok(rt.lights.pagedShadow === held, `image ${at}: the set held, its disks not compiled`)
  }
  landApart()
  await stepUntil(() => rt.lights.pagedShadow !== held, 200, image, 8)
  const made = rt.lights.pagedShadow!
  assert.ok(made !== held, 'the set made again')
  assert.equal(disksReady(session, made.res.layout), true)
})
