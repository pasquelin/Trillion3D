// The instruments' stop gives back the sorted pass's readback of the cursor's pixel (`oitDebug.ts`):
// the ring of staging buffers its figures' view reads, which the stop's releases left held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { litSession } from '../../frame/slots/passSlot.fixture.ts'
import { copyOitPixel, oitDebugFigures } from '../../blend/oit/oitDebug.ts'
import { passSlot } from './debugViewsCode.ts'

test("the stop gives back the readback of the cursor's pixel the sorted pass copied", async (t) => {
  const session = litSession({ oitDebug: 2 })
  t.after(() => session.close())
  await session.backend.prepare()
  const { rt } = session
  const device = rt.gpu.device!
  const pool = device.createBuffer({
    size: 1 << 16,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const buffers = { pool, pixels: 1, nodes: 1, samples: 1, low: 1 }
  copyOitPixel(rt, device, device.createCommandEncoder(), buffers as never, 0)
  assert.ok(oitDebugFigures(rt), 'its readback made')
  assert.equal(passSlot.release?.(rt), true, 'held, given back')
  assert.equal(oitDebugFigures(rt), undefined, 'none left')
})
