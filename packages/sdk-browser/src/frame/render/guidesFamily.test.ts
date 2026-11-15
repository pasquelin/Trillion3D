import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuideSet } from '../../modules/guides/guideSet.ts'
import { families } from '../../session/host/families.ts'
import { askGuidePass } from './encodeGuides.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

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
