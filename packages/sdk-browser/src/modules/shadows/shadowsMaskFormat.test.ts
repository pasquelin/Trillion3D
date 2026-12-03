// The one pass's mask format changed alone (`shadowOnePassProjectionMaxLightsPerPixel` from 16 to 8,
// `rg32uint` to `r32uint`), which makes no set again, after the first image: while the pipelines of
// the new format compile — the projection's, and the denoise's where the local lights' masks are
// filtered —, the frames plan with the count of the format compiled (`followMaskLights`,
// `planMapSettings`) — every image drawn at once, every light shadowed, every mask denoised —, and the
// image after the last landing swaps the format and its pipelines together, once. Red where the
// planned format moved at once: the frames planned over a projection whose pipelines compiled, and
// drew no shadow until they landed; and red where the projection's landing alone swapped it: the
// local lights' masks went undenoised until the denoise of the new format landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  PAGED_SHADOW_DENOISE_PASS,
  PAGED_SHADOW_DENOISE_TILES_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { onePassMaskFormat } from '../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { heard, type Session } from './shadowedWorld.fixture.ts'
import { levelThree } from './shadowsSetMove.fixture.ts'
import { localsPipeline, pipelinesFor } from './pagedShadow/projection/projectionPipelines.ts'
import { denoiseStages } from './pagedShadow/denoise/denoisePass.ts'

/** How many lights of `session` take a shadow this image: a slice of the maps each. */
function shadowedLights({ rt }: Session) {
  const { store } = rt.lights
  let shadowed = 0
  for (let slot = 0; slot < store.count; slot++) if (store.sliceOf(slot) !== -1) shadowed++
  return shadowed
}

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

test('a mask format changed alone keeps every light shadowed on every image while its pipelines compile, and swaps once they landed', async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const device = rt.gpu.device!
  const lights = shadowedLights(session)
  assert.ok(lights > 0, 'lights shadowed before the change')
  const narrow = localsPipeline(pipelinesFor(device, held.res.layout), 'r32uint').pipeline
  assert.equal(narrow.ready, false, 'the narrow format, never asked at 16 lights a pixel')
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  const causes = heard(session)
  const { planned, image } = imagesOf(session, held, lights)
  for (let at = 0; at < 3; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16], 'the format compiled, while the narrow one compiles')
  land()
  for (let waited = 0; waited < 200 && !causes.includes(CAUSE.programLanded); waited++) await turn()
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
  const { session, held, hold, land, landApart } = await levelThree(
    t,
    { shadowRayCountLocal: 2 },
    narrowDenoise,
  )
  const { rt } = session
  const device = rt.gpu.device!
  const lights = shadowedLights(session)
  assert.ok(lights > 0, 'lights shadowed before the change')
  const narrow = localsPipeline(pipelinesFor(device, held.res.layout), 'r32uint').pipeline
  assert.equal(narrow.ready, false, 'the narrow projection, never asked at 16 lights a pixel')
  assert.equal(denoiseReady(session, 'r32uint'), false, 'nor the narrow denoise')
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  const { planned, image } = imagesOf(session, held, lights, true)
  for (let at = 0; at < 2; at++) await image(at)
  land()
  for (let waited = 0; waited < 200 && !narrow.ready; waited++) await turn()
  assert.equal(narrow.ready, true, 'the projection landed')
  assert.equal(denoiseReady(session, 'r32uint'), false, 'the denoise held')
  for (let at = 2; at < 5; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16, 16, 16], 'no swap while its denoise compiles')
  landApart()
  for (let waited = 0; waited < 200 && !denoiseReady(session, 'r32uint'); waited++) await turn()
  assert.equal(denoiseReady(session, 'r32uint'), true, 'the denoise asked ahead, landed')
  for (let at = 5; at < 7; at++) await image(at)
  assert.deepEqual(
    planned,
    [16, 16, 16, 16, 16, 8, 8],
    'the format swapped once, in the image after the last landing',
  )
})
