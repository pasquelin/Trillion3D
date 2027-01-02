// What a view tells of an image with more samples than it has room for names the bound that cut them (#1722).
import test from 'node:test'
import assert from 'node:assert/strict'
import { hairRoomRefusal } from './visibility.ts'
import { hairNodeRoomMost } from './viewGpu.ts'

test('a refusal of room names the bound that applies: the binding of the device, or the ranks a descriptor names', () => {
  const small = hairNodeRoomMost({ maxStorageBufferBindingSize: 2 ** 27 })
  const large = hairNodeRoomMost({ maxStorageBufferBindingSize: 2 ** 32 })
  for (const forward of [true, false]) {
    assert.match(hairRoomRefusal(small, forward), /one binding of the device holds/)
    assert.doesNotMatch(hairRoomRefusal(small, forward), /descriptor/)
    assert.match(hairRoomRefusal(large, forward), /a pixel's descriptor names/)
    assert.doesNotMatch(hairRoomRefusal(large, forward), /binding/)
  }
})
