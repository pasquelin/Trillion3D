// The own rays' round groups (`ownRoundGroup`, `traceHardwareGroups.ts`): the round in a uniform that is the device's tenure's, a group a
// session over it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from '../../../gpu/core/deviceOwners.ts'
import { holdDeviceTenure } from '../../../gpu/core/deviceTenure.ts'
import { ownRoundGroup } from './traceHardwareGroups.ts'

installGpuGlobals()

/** The uniform the group `group` binds (the fake device hands a group's descriptor back). */
const uniformOf = (group: GPUBindGroup) => {
  const [entry] = (group as unknown as GPUBindGroupDescriptor).entries as GPUBindGroupEntry[]
  return (entry!.resource as GPUBufferBinding).buffer
}

// Behaviour: two sessions on one device bind one uniform for a round, so neither holds a buffer of its own to give back at its close;
// another round's is another. Mutant: made on the session's device, each session makes its own, which its close lists as forgotten.
test('a round’s uniform is one buffer in a device’s tenure, the one every session’s group of that round binds; another round’s is another', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const claims = [
    claimGpuDevice(gpu.device, deviceOwner()),
    claimGpuDevice(gpu.device, deviceOwner()),
  ]
  const [first, second] = claims.map((claim) => uniformOf(ownRoundGroup(claim.device, 1)))
  assert.equal(first, second, 'one uniform for both sessions')
  assert.notEqual(uniformOf(ownRoundGroup(claims[0]!.device, 2)), first, 'another round’s another')
  for (const claim of claims) claim.release()
  world()
})
