// The one pass's mask format changed alone (`shadowOnePassProjectionMaxLightsPerPixel` from 16 to 8,
// `rg32uint` to `r32uint`), which makes no set again, swaps the projection's pipelines of the new
// format in ahead: the pipelines a layout was found compiled for are keyed by the format the frame
// plans with (`framePipelinesCompiled`). Red where they stood whatever the format: the frame planned
// over a projection of the new format never asked ahead. A set held for a move keeps the format of
// its last plan (`shadowsSetMove.test.ts`, its masks' test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { turn } from '../../frame/slots/passSlot.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { heard } from './shadowedWorld.fixture.ts'
import { levelThree } from './shadowsSetMove.fixture.ts'
import { framePipelinesCompiled } from './vsm/frame/vsmPipelines.ts'
import { localsPipeline, pipelinesFor } from './vsm/projection/projectionPipelines.ts'

test('a mask format changed alone swaps its projection pipelines in ahead: the frame plans once they landed', async (t) => {
  const { session, held, hold, land } = await levelThree(t)
  const { rt } = session
  const device = rt.gpu.device!
  const { layout } = held.res
  const narrow = localsPipeline(pipelinesFor(device, layout), 'r32uint').pipeline
  assert.equal(narrow.ready, false, 'the narrow format, never asked at 16 lights a pixel')
  hold()
  Object.assign(rt.context, { shadowOnePassProjectionMaxLightsPerPixel: 8 })
  const causes = heard(session)
  session.backend.render(cameraAt(0.12, 5))
  await turn()
  assert.equal(rt.lights.vsm, held, 'no set made again')
  const { shadows } = held.state.maps
  assert.equal(shadows.shadowOnePassProjectionMaxLightsPerPixel, 8, 'planned with the format asked')
  assert.equal(
    framePipelinesCompiled(rt, device, layout, shadows),
    undefined,
    'no plan over a projection whose format compiles',
  )
  land()
  for (let waited = 0; waited < 200 && !causes.includes(CAUSE.programLanded); waited++) await turn()
  assert.equal(narrow.ready, true, 'swapped in ahead, its landing told')
  assert.ok(framePipelinesCompiled(rt, device, layout, shadows), 'found compiled once landed')
})
