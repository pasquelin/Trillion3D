// The switches of the lit program's view uniform the rows of the pass slots turn on
// (`slotSwitches`): each arrived row's code answers its own (`PassSlotCode.switches`), the image
// reads them together; a row whose code is absent turns none on, the lit program on its stand-in
// path. Any row's code: stand-ins served under the occlusion's family and the decals'.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { PassSlotCode } from './passSlot.ts'
import { slotSwitches } from './run.ts'
import { servedFamily, servedOcclusion } from './passSlot.fixture.ts'

/** A row's stand-in code turning `bits` on for the runtime it is asked of, none for another. */
const standIn = (rt: WebgpuPagesRuntime, bits: number): PassSlotCode => ({
  encode() {},
  switches: (asked) => (asked === rt ? bits : 0),
})

test("the lit program's switches are those the arrived rows' code turns on, none of an absent one", async () => {
  const rt = { gpu: {}, context: {} } as unknown as WebgpuPagesRuntime
  const first = servedOcclusion(async () => ({ passSlot: standIn(rt, 0b0100) }))
  const later = servedFamily('decals', async () => ({ passSlot: standIn(rt, 0b1000) }))
  first.open()
  later.open()
  try {
    assert.equal(slotSwitches(rt), 0, 'no code arrived: none')
    await first.demand.load()
    assert.equal(slotSwitches(rt), 0b0100, "the arrived row's own")
    await later.demand.load()
    assert.equal(slotSwitches(rt), 0b1100, 'both rows arrived: both')
    const other = { gpu: {}, context: {} } as unknown as WebgpuPagesRuntime
    assert.equal(slotSwitches(other), 0, 'each asked of the image it lights')
  } finally {
    first.restore()
    later.restore()
  }
})
