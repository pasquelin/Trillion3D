import test from 'node:test'
import assert from 'node:assert/strict'
import { gpuDeviceLedgerOf, installGpuDeviceLedger, ledgerAdmitted } from './deviceLedger.ts'
import { countingAllocator, gpuAllocator, type ResourceAllocator } from './resourceAllocator.ts'
import { namesNoSession, sessionHandle } from './sessionHandle.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test('the ledger sees each allocation, returns it on destroy and installs once', () => {
  const { device, destroyed } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  assert.equal(installGpuDeviceLedger(device), ledger)
  assert.equal(gpuDeviceLedgerOf(device), ledger)
  const buffer = device.createBuffer({
    label: 'Trillion3D pages',
    size: 1000,
    usage: GPUBufferUsage.STORAGE,
  })
  device.createBuffer({ label: 'Trillion3D pages', size: 24, usage: GPUBufferUsage.STORAGE })
  const texture = device.createTexture({
    label: 'Trillion3D display color',
    size: [16, 16],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  device.createBuffer({ size: 8, usage: GPUBufferUsage.STORAGE })
  let snapshot = ledger.snapshot()
  assert.equal(snapshot.bytes, 1024 + 1024 + 8)
  assert.deepEqual(Object.keys(snapshot.byLabel), [
    'Trillion3D pages',
    'Trillion3D display color',
    'unlabeled',
  ])
  assert.equal(snapshot.live, 4)
  assert.equal(snapshot.unknownFormats, 0)
  buffer.destroy()
  texture.destroy()
  texture.destroy()
  assert.deepEqual(
    destroyed.map((resource) => resource.label ?? ''),
    ['Trillion3D pages', 'Trillion3D display color', 'Trillion3D display color'],
  )
  snapshot = ledger.snapshot()
  assert.equal(snapshot.bytes, 24 + 8)
  assert.equal(snapshot.live, 2)
})

test('a format outside the table counts zero bytes and declares itself, never an estimate', () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device)
  device.createTexture({ size: [8, 8], format: 'r8snorm', usage: GPUTextureUsage.TEXTURE_BINDING })
  assert.deepEqual(ledger.snapshot(), {
    bytes: 0,
    byLabel: { unlabeled: 0 },
    unknownFormats: 1,
    live: 1,
  })
  assert.equal(gpuDeviceLedgerOf(undefined), undefined)
})

test('a budget refusal names the allocation it refused, by the label the engine wrote', () => {
  const gpu = fakeDevice()
  const handle = sessionHandle(gpu.device, '@t3d:7')
  const ledger = installGpuDeviceLedger(handle.device, { limit: () => 100 })
  handle.device.createBuffer({
    label: 'pagedShadow.pageTable',
    size: 90,
    usage: GPUBufferUsage.STORAGE,
  })
  const refused =
    'GPU_BUDGET_EXCEEDED: requested=20, label=pagedShadow.pagePool1, held=90, limit=100; heaviest: pagedShadow.pageTable=90'
  assert.throws(
    () =>
      handle.device.createBuffer({
        label: 'pagedShadow.pagePool1',
        size: 20,
        usage: GPUBufferUsage.STORAGE,
      }),
    { message: refused },
    "the session's tag is joined below the ledger: the label is the engine's own",
  )
  assert.equal(ledger.refusal?.message, refused)
  assert.equal(gpu.buffers.length, 1, 'the refused buffer never reaches the device')
  // A texture is named the same way, and an allocation without a label says so.
  assert.throws(
    () =>
      handle.device.createTexture({
        label: 'pagedShadow.depth',
        size: [4, 4],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      }),
    {
      message:
        'GPU_BUDGET_EXCEEDED: requested=64, label=pagedShadow.depth, held=90, limit=100; heaviest: pagedShadow.pageTable=90',
    },
  )
  assert.throws(() => handle.device.createBuffer({ size: 11, usage: GPUBufferUsage.STORAGE }), {
    message:
      'GPU_BUDGET_EXCEEDED: requested=11, label=unlabeled, held=90, limit=100; heaviest: pagedShadow.pageTable=90',
  })
  assert.equal(gpu.textures.length, 0)
  handle.release()
})

test('a shared allocation refused by a session budget carries its own label to that budget', () => {
  const gpu = fakeDevice()
  const base = installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const handle = sessionHandle(gpu.device, '@t3d:8')
  const session = installGpuDeviceLedger(handle.device, { base, limit: () => 100 })
  handle.device.createBuffer({ label: 'main view', size: 90, usage: GPUBufferUsage.STORAGE })
  const refused =
    'GPU_BUDGET_EXCEEDED: requested=20, label=shared cache, held=90, limit=100; heaviest: main view=90'
  assert.throws(
    () =>
      gpu.device.createBuffer({ label: 'shared cache', size: 20, usage: GPUBufferUsage.STORAGE }),
    {
      message: refused,
    },
  )
  assert.equal(session.refusal?.message, refused)
  assert.equal(base.refusal?.message, refused, 'the device that made the request reads it too')
  assert.equal(base.bytes, 0)
  session.releaseAdmission()
  handle.release()
})

test('a tentative allocation past the limit throws without refusing the session', () => {
  const gpu = fakeDevice()
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => 100 })
  gpu.device.createBuffer({ label: 'held', size: 90, usage: GPUBufferUsage.STORAGE })
  assert.equal(ledger.room, 10)
  assert.throws(
    () =>
      ledger.tentative(() =>
        gpu.device.createBuffer({ label: 'big', size: 20, usage: GPUBufferUsage.STORAGE }),
      ),
    /GPU_BUDGET_EXCEEDED/,
  )
  assert.equal(ledger.refusal, undefined, 'a caller with a fallback is not a refused session')
  assert.equal(
    ledger.tentative(() => 7),
    7,
  )
  assert.throws(() =>
    gpu.device.createBuffer({ label: 'big', size: 20, usage: GPUBufferUsage.STORAGE }),
  )
  assert.match(ledger.refusal!.message, /label=big/, 'outside it, a refusal stands as ever')
})

test("a shared allocation made tentatively past another session's limit refuses no session", () => {
  const gpu = fakeDevice()
  const base = installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const [a, b] = ['@t3d:9', '@t3d:10'].map((tag) => sessionHandle(gpu.device, tag))
  const first = installGpuDeviceLedger(a.device, { base, limit: () => 100 })
  const second = installGpuDeviceLedger(b.device, { base, limit: () => 100 })
  b.device.createBuffer({ label: 'held', size: 90, usage: GPUBufferUsage.STORAGE })
  // The first session tries a shared allocation it has a smaller one to fall back on: past the
  // second's limit, it throws as ever, and neither session is refused for it.
  assert.throws(
    () =>
      first.tentative(() =>
        gpu.device.createBuffer({ label: 'shared', size: 20, usage: GPUBufferUsage.STORAGE }),
      ),
    /GPU_BUDGET_EXCEEDED: requested=20, label=shared/,
  )
  assert.equal(second.refusal, undefined, 'the other session is not refused for it')
  assert.equal(first.refusal, undefined)
  // Outside it, the same allocation refuses the session whose limit it crosses, as ever.
  assert.throws(() =>
    gpu.device.createBuffer({ label: 'shared', size: 20, usage: GPUBufferUsage.STORAGE }),
  )
  assert.match(second.refusal!.message, /label=shared/)
  for (const session of [first, second]) session.releaseAdmission()
  a.release()
  b.release()
})

// The sweep frees what is held by design between uses (`declareHeld`) as what it is there for, and
// names what a teardown forgot, by label and bytes, tallied on the session's ledger and its base's.
test("a session's sweep destroys what its handle still holds, names what was forgotten, and never a shared cache", () => {
  const gpu = fakeDevice()
  const base = installGpuDeviceLedger(gpu.device, { counts: namesNoSession })
  const handle = sessionHandle(gpu.device, '@t3d:9')
  const session = installGpuDeviceLedger(handle.device, { base })
  const usage = GPUBufferUsage.STORAGE
  const shared = gpu.device.createBuffer({ label: 'shared cache', size: 8, usage })
  const kept = handle.device.createBuffer({ label: 'held readback', size: 8, usage })
  const gone = handle.device.createBuffer({ label: 'destroyed', size: 8, usage })
  handle.device.createTexture({
    label: 'forgotten',
    size: [2, 2],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  gone.destroy()
  session.declareHeld(kept)
  handle.release()
  assert.deepEqual(session.sweep(), [{ label: 'forgotten', bytes: 16 }], 'the held one is no leak')
  for (const ledger of [session, base])
    assert.deepEqual([...ledger.forgotten], [['forgotten', 16]], 'tallied')
  assert.deepEqual(
    gpu.destroyed.map((resource) => resource.label),
    ['destroyed', 'held readback', 'forgotten'],
  )
  // Each made under the handle's tag (the kit records the label untagged).
  for (const label of ['destroyed', 'held readback', 'forgotten'])
    assert.ok(gpu.labels.includes(`${label} @t3d:9`), label)
  assert.equal(session.snapshot().bytes, base.bytes, 'the session counts nothing of its own')
  assert.deepEqual(session.sweep(), [], 'a second sweep finds nothing')
  assert.ok(!gpu.destroyed.includes(shared as never), 'the shared cache stays')
  assert.ok(gpu.destroyed.includes(kept as never))
})

test('one admission sequence: the held allocation is given back whichever answers, its bytes credited to the replacement', () => {
  const gpu = fakeDevice()
  installGpuDeviceLedger(gpu.device, { limit: () => 100 })
  gpu.device.createBuffer({ label: 'held', size: 90, usage: GPUBufferUsage.STORAGE })
  const given: string[] = []
  const held = (name: string, bytes: number) => ({ bytes, dispose: () => void given.push(name) })
  const next = (label: string, size: number) => () =>
    gpu.device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE })
  // Another 90 bytes fit only because the held 90 are credited: the replacement is made, the held one given back.
  const made = ledgerAdmitted(gpu.device, {
    held: held('first', 90),
    asked: 90,
    what: 'a view',
    make: next('second', 90),
  })
  assert.ok(made.value && !made.why)
  assert.deepEqual(given, ['first'])
  // With no room the answer says why, nothing is made, and the held allocation is given back all the same.
  const refused = ledgerAdmitted(gpu.device, {
    held: held('second', 90),
    asked: 500,
    what: 'a view',
    make: next('third', 500),
  })
  assert.match(refused.why!, /no room for a view/)
  assert.deepEqual(given, ['first', 'second'])
  // A failure that is no refusal is thrown, the held allocation given back first.
  const open = fakeDevice()
  installGpuDeviceLedger(open.device, { limit: () => 100 })
  assert.throws(
    () =>
      ledgerAdmitted(open.device, {
        held: held('third', 0),
        asked: 1,
        what: 'a view',
        make: () => {
          throw new Error('device lost')
        },
      }),
    /device lost/,
  )
  assert.deepEqual(given, ['first', 'second', 'third'])
  // A first allocation holds nothing to give back.
  assert.ok(ledgerAdmitted(open.device, { asked: 1, what: 'a view', make: () => 1 }).value)
})

test('the bytes a view asks of the budget are the allocations it makes, counted by the same list', () => {
  const gpu = fakeDevice()
  const view = (allocator: ResourceAllocator) => {
    allocator.texture('plane', [16, 8], 'rgba16float')
    allocator.texture('volume', [4, 4, 4], 'rgba16float', { dimension: '3d' })
    allocator.buffer('uniform', 10, 'uniform')
  }
  const counting = countingAllocator()
  view(counting)
  const made = gpuAllocator(gpu.device, 'Trillion3D test')
  view(made)
  // A plane and a volume of eight bytes a texel, a uniform of ten words held to forty bytes.
  assert.equal(counting.bytes(), 16 * 8 * 8 + 4 * 4 * 4 * 8 + 40)
  assert.equal(made.bytes(), counting.bytes())
  assert.deepEqual(
    gpu.textures.map((texture) => texture.label),
    ['Trillion3D test plane', 'Trillion3D test volume'],
  )
  made.destroy()
  assert.equal(gpu.destroyed.length, 3, 'all given back together')
})
