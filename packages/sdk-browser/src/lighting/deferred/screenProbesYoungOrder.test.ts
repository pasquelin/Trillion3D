// The screen probes' young history in the frame: the words the last image set aside are laid back over the history before the young
// tiles' list is emptied, the encoder's copies into the list and its dispatches over it read in their order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { probesRuntime } from './screenProbesRuntime.fixture.ts'
import {
  placeScreenProbes,
  traceScreenProbes,
} from '../../modules/bounce/kit.fixture.ts'

test('the words the last image set aside are laid back before the young tiles’ list is emptied: the copy back reads the list the last image left', async () => {
  const { h, rt, encode } = await probesRuntime()
  await encode()
  const young = rt.gpu.screenProbes!.resources.young
  // The encoder's copies into the list and the dispatches over it, in the order they are encoded.
  const order: string[] = []
  const encoder = h.encoder as unknown as Record<string, (...args: unknown[]) => unknown>
  const copy = encoder.copyBufferToBuffer!,
    begin = encoder.beginComputePass!
  encoder.copyBufferToBuffer = (...args) => {
    if (args[2] === young) order.push('emptied')
    return copy(...args)
  }
  encoder.beginComputePass = (...args) => {
    const pass = begin(...args) as Record<string, (...args: unknown[]) => unknown>
    const indirect = pass.dispatchWorkgroupsIndirect!
    pass.dispatchWorkgroupsIndirect = (...over) => {
      if (over[0] === young) order.push('read')
      return indirect(...over)
    }
    return pass
  }
  try {
    traceScreenProbes(rt, h.encoder, placeScreenProbes(rt, h.encoder))
  } finally {
    encoder.copyBufferToBuffer = copy
    encoder.beginComputePass = begin
  }
  assert.deepEqual(
    order,
    ['read', 'emptied', 'read', 'read'],
    'the copy back over the last list, the list emptied, then the filter and its copy over this image’s',
  )
})
