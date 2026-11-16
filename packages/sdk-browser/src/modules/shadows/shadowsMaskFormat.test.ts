// The one pass's mask format changed alone (`shadowOnePassProjectionMaxLightsPerPixel` from 16 to 8,
// `rg32uint` to `r32uint`), which makes no set again, after the first image: while the projection's
// pipelines of the new format compile, the frames plan with the count of the format compiled
// (`followMaskLights`, `planMapSettings`) — every image drawn at once, every light shadowed —, and the
// image after their landing swaps the format and its pipelines together, once. Red where the planned
// format moved at once: the frames planned over a projection whose pipelines compiled, and drew no
// shadow until they landed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { heard, type Session } from './shadowedWorld.fixture.ts'
import { levelThree } from './shadowsSetMove.fixture.ts'
import { localsPipeline, pipelinesFor } from './vsm/projection/projectionPipelines.ts'

/** How many lights of `session` take a shadow this image: a slice of the maps each. */
function shadowedLights({ rt }: Session) {
  const { store } = rt.lights
  let shadowed = 0
  for (let slot = 0; slot < store.count; slot++) if (store.sliceOf(slot) !== -1) shadowed++
  return shadowed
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
  /** The count each image was planned with. */
  const planned: number[] = []
  const image = async (at: number) => {
    const drawn = session.drawnImages()
    session.backend.render(cameraAt(0.12 + at * 0.02, 5))
    await turn()
    assert.equal(session.drawnImages(), drawn + 1, `image ${at} drawn at once`)
    assert.equal(rt.lights.vsm, held, 'no set made again')
    assert.equal(shadowedLights(session), lights, `image ${at}: every light keeps its shadow`)
    planned.push(held.state.maps.shadows.shadowOnePassProjectionMaxLightsPerPixel)
  }
  for (let at = 0; at < 3; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16], 'the format compiled, while the narrow one compiles')
  land()
  for (let waited = 0; waited < 200 && !causes.includes(CAUSE.programLanded); waited++) await turn()
  assert.equal(narrow.ready, true, 'swapped in ahead, its landing told')
  for (let at = 3; at < 5; at++) await image(at)
  assert.deepEqual(planned, [16, 16, 16, 8, 8], 'the format swapped once, in the image after the landing')
})
