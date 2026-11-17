// The graph programs held by the any-hit test: the maker of a pass is released with the last pass naming it, and a replaced device forgets what it made.

import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaskHold } from './sceneMaskHold.ts'
import type { SceneMaskPrograms } from './sceneMaskPrograms.ts'
import { isReady, next, old, pass } from './sceneMaskHold.fixture.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'

test('the maker of a pass is released when the last pass naming it is forgotten, not before', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  let released = 0
  const make = Object.assign(pass({ next: true }), { release: () => released++ })
  hold.use('a', 'k', make, isReady)
  // b keeps running for a while after a is forgotten (a pass is forgotten after 600 settlings away).
  for (let frame = 2; frame < 400; frame++) {
    hold.use('b', 'k', make, isReady)
    hold.settle(old, frame, undefined, NO_GATE)
  }
  for (let frame = 400; frame < 800; frame++) hold.settle(old, frame, undefined, NO_GATE)
  assert.equal(released, 0, 'a is forgotten, b still names the maker')
  for (let frame = 800; frame < 1100; frame++) hold.settle(old, frame, undefined, NO_GATE)
  assert.equal(released, 1, 'released once, with the last pass that names the maker')
})

test('a maker over a text key frees what it kept for the key when released', async () => {
  const { heldMakerOf, oncePerDeviceOverPrograms } = await import('./sceneMaskPrograms.ts')
  const device = {} as GPUDevice
  let built = 0,
    freed = 0
  const kernelOf = oncePerDeviceOverPrograms((_device: GPUDevice, key: string) => ({
    key,
    n: ++built,
  }))
  const maker = heldMakerOf(kernelOf, () => void freed++)
  const make = maker(device, 'k')
  assert.equal(make(old), make(old), 'one kernel for a set')
  assert.equal(maker(device, 'k'), make, 'one maker for a device and a key')
  make.release?.()
  assert.equal(freed, 1)
  assert.notEqual(maker(device, 'k'), make, 'the maker is made again')
  assert.equal(kernelOf(device, 'k', old).n, 2, 'and its kernel with it')
})

test('a maker over a text key forgets all it made for a device, whatever its key', async () => {
  const { oncePerDeviceOverPrograms } = await import('./sceneMaskPrograms.ts')
  const device = {} as GPUDevice
  let built = 0
  const kernelOf = oncePerDeviceOverPrograms((_device: GPUDevice, key: string) => ({
    key,
    n: ++built,
  }))
  const first = [kernelOf(device, 'a', old), kernelOf(device, 'b', next)]
  assert.equal(kernelOf(device, 'a', old), first[0], 'kept for the device, the key and the set')
  kernelOf.forgetDevice(device)
  assert.equal(kernelOf(device, 'a', old).n, 3, 'made again after the whole device is forgotten')
  assert.equal(kernelOf(device, 'b', next).n, 4, 'every key of it')
})

test('a maker shared by two holds frees its bookkeeping only when the last hold forgets it', async () => {
  const { heldMakerOf, oncePerDeviceOverPrograms } = await import('./sceneMaskPrograms.ts')
  const device = {} as GPUDevice
  let freed = 0
  const kernelOf = oncePerDeviceOverPrograms((_device: GPUDevice, key: string) => ({ key }))
  const make = heldMakerOf(kernelOf, () => void freed++)(device, 'k')
  const first = createMaskHold(),
    second = createMaskHold()
  for (const hold of [first, second]) {
    hold.settle(old, 1, undefined, NO_GATE)
    hold.use('a', 'k', make, () => true)
  }
  // The first hold forgets its pass (600 settlings away); the second keeps using it.
  for (let frame = 2; frame < 700; frame++) {
    first.settle(old, frame, undefined, NO_GATE)
    second.use('a', 'k', make, () => true)
    second.settle(old, frame, undefined, NO_GATE)
  }
  assert.equal(freed, 0, 'the second hold still names the maker')
  for (let frame = 700; frame < 1400; frame++) second.settle(old, frame, undefined, NO_GATE)
  assert.equal(freed, 1, 'freed once, with the last hold')
})

test('a group is decided from the passes that run: a member back after a pause gets nothing until its kernels are ready on the set the group runs on', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const rays = { next: true },
    lighting = { next: false }
  const use = (name: string, done: { next: boolean }) =>
    hold.use(name, '', pass(done), isReady, undefined, 'hits')
  use('rays', rays)
  use('lighting', lighting)
  hold.settle(old, 2, undefined, NO_GATE)
  // The lighting pauses for an image; the swap is made without it, as for any pass that did not run.
  use('rays', rays)
  assert.equal(hold.settle(next, 3, undefined, NO_GATE), next)
  // It comes back: its kernels are ready only on the old set, so it does not run; the group is not kept on the old set for it.
  assert.equal(use('lighting', lighting), undefined)
  assert.equal(
    use('rays', rays)?.programs,
    next,
    'one set for the group: the one the passes that ran have',
  )
  lighting.next = true
  use('rays', rays)
  use('lighting', lighting)
  hold.settle(next, 4, undefined, NO_GATE)
  assert.equal(use('rays', rays)?.programs, next)
  assert.equal(use('lighting', lighting)?.programs, next)
})

test('a group member idle since a set was held does not keep the running members on it when the held set changes', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const both = { next: true },
    idle = { next: false }
  const use = (name: string, done: { next: boolean }) =>
    hold.use(name, '', pass(done), isReady, undefined, 'hits')
  use('running', both)
  use('idle', idle)
  hold.settle(old, 2, undefined, NO_GATE)
  // From here on only one member runs; the other has `old` as its last ready set and never compiles `next`.
  use('running', both)
  hold.settle(old, 3, undefined, NO_GATE)
  use('running', both)
  assert.equal(hold.settle(next, 4, undefined, NO_GATE), next)
  assert.equal(use('running', both)?.programs, next)
})

test('a pass whose maker changes releases the old one and acquires the new one, once each while a pass names them', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const events: string[] = []
  const maker = (name: string) =>
    Object.assign(pass({ next: true }), {
      acquire: () => events.push(`+${name}`),
      release: () => events.push(`-${name}`),
    })
  const first = maker('first'),
    second = maker('second')
  hold.use('a', 'k', first, isReady)
  hold.use('b', 'k', first, isReady)
  assert.deepEqual(events, ['+first'])
  hold.use('a', 'k', second, isReady)
  assert.deepEqual(events, ['+first', '+second'], 'b still names the first maker')
  hold.use('b', 'k', second, isReady)
  assert.deepEqual(events, ['+first', '+second', '-first'])
  hold.use('b', 'k', second, isReady)
  assert.deepEqual(events, ['+first', '+second', '-first'], 'the same maker changes nothing')
})

test('a hold dropped releases the maker of every pass, once per maker', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const events: string[] = []
  const shared = Object.assign(pass({ next: true }), { release: () => events.push('shared') }),
    alone = Object.assign(pass({ next: true }), { release: () => events.push('alone') })
  hold.use('a', 'k', shared, isReady)
  hold.use('b', 'k', shared, isReady)
  hold.use('c', 'k', alone, isReady)
  hold.dispose()
  assert.deepEqual(events.sort(), ['alone', 'shared'])
  hold.dispose()
  assert.equal(events.length, 2, 'nothing is released twice')
})

test('a pass whose maker changes (a replaced device) forgets what the old maker made: no kernel of the old device is returned', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const device = (name: string, ready: boolean) => (programs: SceneMaskPrograms) => ({
    ready,
    programs,
    name,
  })
  const ready = (kernel: { ready: boolean }) => kernel.ready
  assert.equal(hold.use('a', 'k', device('first', true), ready)?.kernel.name, 'first')
  hold.settle(old, 2, undefined, NO_GATE)
  const second = hold.use('a', 'k', device('second', false), ready)
  assert.equal(second?.kernel.name, 'second', 'the old device kernels are not the fallback')
  assert.equal(second?.programs, old)
})

test('a hold dropped serves no pass and acquires nothing', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  hold.dispose()
  const events: string[] = []
  const maker = Object.assign(pass({ next: true }), {
    acquire: () => events.push('+'),
    release: () => events.push('-'),
  })
  assert.equal(hold.use('a', 'k', maker, isReady), undefined)
  assert.equal(hold.use('a', 'k', maker, isReady, undefined, 'group'), undefined)
  assert.deepEqual(events, [], 'a maker named after the drop is never acquired, so never leaked')
})

test('a pass whose maker changes has its refusals forgotten: the refusal of the new maker is said again', () => {
  const hold = createMaskHold()
  hold.settle(old, 1, undefined, NO_GATE)
  const said: string[] = []
  const report = (name: string) => said.push(name)
  // Another pass keeps compiling, so the set `next` stays a candidate while the refusals are told.
  const blocker = pass({ next: false })
  const refusedOver = (name: string, make: (programs: SceneMaskPrograms) => unknown) => {
    hold.use('blocker', '', blocker, isReady)
    hold.use(name, '', make as typeof blocker, isReady, () => false)
  }
  const ready = (programs: SceneMaskPrograms) => ({ ready: programs === old, programs })
  refusedOver('p', ready)
  hold.settle(next, 2, report, NO_GATE)
  assert.deepEqual(said, ['p|'])
  // A replaced device: a new maker, with the same refusal over the same set.
  refusedOver('p', (programs) => ({ ready: programs === old, programs }))
  hold.settle(next, 3, report, NO_GATE)
  assert.deepEqual(said, ['p|', 'p|'], 'said again for the new maker')
})
