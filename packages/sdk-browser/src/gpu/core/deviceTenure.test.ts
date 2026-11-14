import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { deviceOwner } from '../../../../../tests/kit/fakeDevice/fakeWebgpuDevice.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { installGpuDeviceLedger } from './deviceLedger.ts'
import { holdDeviceTenure, oncePerSharedDevice, oncePerSharedDeviceKey } from './deviceTenure.ts'
import { sharedGpuDevice } from './sessionHandle.ts'
import { clearVolumeView } from './standIns.ts'

installGpuGlobals()

/** A stand-in buffer made once in a tenure, as the engine's stand-ins are. */
const standIn = oncePerSharedDevice((device) =>
  device.createBuffer({ label: 'stand-in', size: 16, usage: GPUBufferUsage.UNIFORM }),
)

/** How many stand-ins `gpu` destroyed. */
const destroyedOf = (gpu: ReturnType<typeof fakeDevice>) =>
  gpu.destroyed.filter(({ label }) => label === 'stand-in').length

// Behaviour: a world holds its device's tenure across its sessions (`pageWorldDevice`): its page
// hidden past its delay, the session closed and another opened, the new one binds the stand-ins the
// first made — the same objects, made on the device, so the new session's ledger counts none and
// the closed one's close destroyed none —, and the world disposed leaves the device holding none.
// Mutant: `oncePerSharedDevice` keyed on the handle it is given makes them again for each session.
test('a world hidden a while and shown again binds the stand-ins its first session made, and its dispose destroys them', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const made = standIn(first.device),
    view = clearVolumeView(first.device)
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  const ledger = installGpuDeviceLedger(second.device)
  assert.equal(standIn(second.device), made, 'the same buffer')
  assert.equal(clearVolumeView(second.device), view, 'the same stand-in of the engine')
  assert.deepEqual(ledger.snapshot().byLabel, {}, 'none on the new session’s ledger')
  assert.equal(destroyedOf(gpu), 0, 'the closed session destroyed none')
  second.release()
  world()
  assert.equal(destroyedOf(gpu), 1, 'the world disposed, the device holds none')
})

// Behaviour: two worlds on one device share its stand-ins; the second disposed destroys none while
// the first holds the device, the first disposed destroys them, and a tenure begun after makes its
// own.
test('two worlds on one device share the stand-ins, destroyed once the last lets the device go', () => {
  const gpu = fakeDevice()
  const one = holdDeviceTenure(gpu.device),
    two = holdDeviceTenure(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const made = standIn(claim.device)
  claim.release()
  two()
  two()
  assert.equal(destroyedOf(gpu), 0, 'a release twice is one')
  const again = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(standIn(again.device), made, 'still the first world’s tenure')
  again.release()
  one()
  assert.equal(destroyedOf(gpu), 1)
  const later = claimGpuDevice(gpu.device, deviceOwner())
  assert.notEqual(standIn(later.device), made, 'a tenure begun anew makes its own')
  later.release()
  assert.equal(destroyedOf(gpu), 2, 'and the last claim gone, ends it')
})

/** A stand-in made of another, asking it through the maker it was given (as the light profile's
 *  asks the rect atlas's). */
const built = oncePerSharedDevice((device) => ({ part: standIn(device) }))

// Behaviour: a stand-in made of another asks it through the maker it was given, and gets the
// tenure's own: one buffer, destroyed once. Mutant: `once` resolving its device by the session
// handle alone (`sharedGpuDevice`) opens a second tenure under the maker and makes the part again.
test('a stand-in made of another binds the tenure’s own, destroyed once at its end', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(built(claim.device).part, standIn(claim.device), 'the same buffer')
  claim.release()
  world()
  assert.equal(destroyedOf(gpu), 1, 'one made, one destroyed')
})

/** A stand-in that makes a source, copies it and destroys it at once (as the blue noise's frame). */
const copied = oncePerSharedDevice((device) => {
  const source = device.createBuffer({ label: 'source', size: 16, usage: GPUBufferUsage.COPY_SRC })
  source.destroy()
  return { kept: standIn(device) }
})

// Behaviour: what a stand-in destroys before the tenure ends leaves it: the end destroys it no
// second time, and nothing the tenure keeps names it. Mutant: the tenure's list kept whole until its
// end destroys the source twice.
test('a source a stand-in destroyed at once leaves the tenure: its end destroys it no second time', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  copied(claim.device)
  claim.release()
  world()
  const sources = gpu.destroyed.filter(({ label }) => label === 'source').length
  assert.deepEqual([sources, destroyedOf(gpu)], [1, 1])
})

/** A stand-in of each format, as the reflections' empty cache is. */
const keyed = oncePerSharedDeviceKey((device, format: string) =>
  device.createBuffer({ label: `keyed ${format}`, size: 16, usage: GPUBufferUsage.UNIFORM }),
)

// Behaviour: a stand-in of a key is made once a key in a tenure and shared across its sessions;
// `known` answers what the tenure the device is in made, and nothing once it ended. Mutant: the
// keyed values held by the session's handle make them again for the second session.
test('a keyed stand-in is made once a key in a tenure; `known` answers the tenure the device is in', () => {
  const gpu = fakeDevice()
  const world = holdDeviceTenure(gpu.device)
  const first = claimGpuDevice(gpu.device, deviceOwner())
  const made = standIn(first.device),
    a = keyed(first.device, 'a')
  first.release()
  const second = claimGpuDevice(gpu.device, deviceOwner())
  assert.equal(keyed(second.device, 'a'), a, 'the same buffer for the same key')
  assert.notEqual(keyed(second.device, 'b'), a, 'another for another key')
  assert.equal(standIn.known(second.device), made, 'known through another session')
  second.release()
  world()
  assert.equal(standIn.known(gpu.device), undefined, 'the tenure ended, nothing known')
})

/** The maker a stand-in is made on, as the stand-in saw it. */
const seenMaker = oncePerSharedDevice((device) => ({
  device,
  shared: sharedGpuDevice(device),
  sampler: device.createSampler,
}))

// Behaviour: a tenure's maker is a plain face of the device: the device behind it is the device,
// its queue the device's, its methods the same function at each read. Mutant: a method bound at
// each read (as a forwarding wrapper's) is another function the second time.
test('a tenure’s maker answers the device behind it, its methods bound once', () => {
  const gpu = fakeDevice()
  const claim = claimGpuDevice(gpu.device, deviceOwner())
  const seen = seenMaker(claim.device)
  assert.equal(seen.shared, gpu.device, 'the device behind the maker')
  assert.equal(seen.device.queue, gpu.device.queue, 'the device’s queue')
  assert.equal(seen.device.createSampler, seen.sampler, 'the same method at each read')
  claim.release()
})
