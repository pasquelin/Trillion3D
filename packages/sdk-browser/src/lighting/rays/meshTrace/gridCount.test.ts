// The meshes a grid's scatter had no room for left their cells with no word (#1572): the count read back says so, once, with the
// setting that makes the lists longer.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'
import { gridCountReader, type GridShort } from './gridCount.ts'

test('meshes past the lists’ room are told once, read back without waiting; a grid with room says nothing', async (t) => {
  const { device } = fakeDevice()
  const held: GridShort = {}
  const reader = gridCountReader(device, held, 1000)
  t.after(() => reader.dispose())
  const count = device.createBuffer({
    size: 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
  })
  /** Fifteen images whose scatter was asked `asked` entries: one of them is read. */
  const images = async (asked: number) => {
    device.queue.writeBuffer(count, 0, new Uint32Array([asked]))
    for (let k = 0; k < 15; k++) {
      reader.sample(device.createCommandEncoder(), count)
      reader.submitted()
      await turns(1)
    }
    return held.short
  }
  assert.equal(await images(1000), undefined, 'every mesh has its place')
  const said = await images(1007)
  assert.match(said!, /room for 1000 .* asked 1007:.*meshFieldTraceAverageCulledCount/)
  assert.equal(await images(4000), said, 'said once')
})
