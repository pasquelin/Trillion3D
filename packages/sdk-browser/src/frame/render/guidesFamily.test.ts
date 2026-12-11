import test from 'node:test'
import assert from 'node:assert/strict'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { anyGuideShown, createGuideSet } from '../../modules/guides/engine.ts'
import { families } from '../../session/host/families.ts'
import { recordedRaycast } from '../../session/world/raycast.fixture.ts'
import { askGuidePass } from './encodeGuides.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test("a WebGPU world that holds no guide never fetches the guides' code", async () => {
  const guides = createGuideSet()
  const rt = {
    gpu: { displayView: {}, depthView: {} },
    run: {},
    context: { guides },
  } as unknown as WebgpuPagesRuntime
  const noGpu = {} as never
  askGuidePass(rt, noGpu)
  guides.lines({ positions: [0, 0, 0, 1, 0, 0] }).remove()
  askGuidePass(rt, noGpu)
  await families.guides.settled()
  assert.equal(families.guides.arrived, false, 'no guide held: no import started')
})

test('a world whose guides are all hidden makes its pass as their code lands, never asks it for a pick', async () => {
  const guides = createGuideSet()
  const line = guides.lines({ positions: [0, 0, 0, 1, 0, 0] }).setVisible(false)
  guides.points({ positions: [0, 0, -10], camera: new Camera('perspective') }).setVisible(false)
  const { raycast } = recordedRaycast({ guides })
  assert.equal(await raycast({ x: 200, y: 200 }, { guides: true }), null, 'nothing met')
  await families.guides.settled()
  assert.equal(families.guides.arrived, false, 'a pick of none shown asks nothing')
  const { device } = fakeDevice()
  const signal = new AbortController().signal
  const rt = {
    gpu: { device },
    run: {},
    signal,
    context: { guides },
  } as unknown as WebgpuPagesRuntime
  askGuidePass(rt, device)
  assert.equal(rt.gpu.guides, undefined, 'its code on its way')
  await families.guides.settled()
  assert.equal(families.guides.arrived, true, 'asked ahead, before a guide shows')
  assert.ok(rt.gpu.guides, 'the pass made as the code landed, no image asked')
  line.setVisible(true)
  assert.equal(anyGuideShown(guides), true, 'one shown again')
  line.remove()
  assert.equal(anyGuideShown(guides), false, 'and removed')
})
