// What a cut whose slots grew in place holds and hands out (`slotGrowth.ts`): the tables in place,
// never one it let go; flags as large as the pages it lists; a refusal forgotten once memory is let
// go; and nothing of a growth that failed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { yieldToEventLoop } from '../../frame/scheduling.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { heldRecords } from '../../gpu/core/recordLayout.ts'
import { viewTexture } from '../../../../../tests/kit/fakeDevice/fakeWorldPose.ts'
import { FLAG_TABLE } from './cut/cutTables.ts'
import { dagFlagShape, flagShapeWords } from './flagSections.ts'
import { seatsOf, seedOf } from './runtime/runtimeSeats.fixture.ts'
import { made, refusing, slowly, type Run } from './slotGrowth.fixture.ts'

/** The names `of` answers, its own and those it is joined from. */
function namesOf(of: object) {
  const names = new Set<string>()
  for (let at = of; at && at !== Object.prototype; at = Object.getPrototypeOf(at) as object)
    for (const name of Object.getOwnPropertyNames(at)) names.add(name)
  return names
}

/** The device's own objects among what the cut hands out, two objects deep, each by its path. */
function handedOut({ selection }: Run) {
  const found = new Map<string, object>()
  const walk = (of: object, path: string, depth: number) => {
    for (const key of namesOf(of)) {
      const value = (of as Record<string, unknown>)[key]
      if (!value || typeof value !== 'object' || ArrayBuffer.isView(value)) continue
      const texture = viewTexture(value as GPUTextureView) as object | undefined
      if (texture || 'usage' in value) found.set(`${path}${key}`, texture ?? value)
      else if (depth) walk(value, `${path}${key}.`, depth - 1)
    }
  }
  walk(selection, '', 2)
  walk(selection.cutTables()!, 'cutTables().', 1)
  return found
}

/** The entries of each bind group the device made, in order. */
const groupsOf = ({ gpu }: Run) => gpu.bindGroups.map(({ entries }) => [...entries])

test('nothing the cut hands out leads to a table its growth let go', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { selection, gpu, seats, cells } = run,
    before = handedOut(run)
  assert.ok(before.has('cellStates.view') && before.has('info'), [...before.keys()].join())
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  run.sync()
  await made(run)
  assert.ok(selection.commitGrownTables())
  destroyAllRetired(gpu.device)
  for (const [path, held] of handedOut(run))
    assert.ok(!gpu.destroyed.includes(held as never), `${path} is destroyed`)
  assert.equal(selection.cellStates!.view, selection.cutTables()!.cold)
  // What the next image binds.
  const bound = groupsOf(run).findLast((entries) =>
    entries.some(({ resource }) => resource === selection.cutTables()!.cold),
  )!
  for (const { resource } of bound) {
    const texture = viewTexture(resource as GPUTextureView) as object | undefined
    assert.ok(!gpu.destroyed.includes((texture ?? resource) as never))
  }
  selection.dispose()
})

/** The words the flags of the cut hold, as the device last made them. */
const flagWords = ({ gpu }: Run) =>
  heldRecords(
    FLAG_TABLE,
    gpu.textures.findLast(({ label }) => label === FLAG_TABLE.label)!.size as [
      number,
      number,
      number,
    ],
  )

test('a cut lists no more pages than its roots name, whatever slots it takes', async () => {
  const { cut, selection } = await seatsOf(30, 8, 100),
    { names } = cut.slots!
  assert.ok(names < cut.pageCount, 'names kept for the slots to come')
  assert.equal(
    dagFlagShape(cut, undefined, cut.slots!.most).candCap,
    dagFlagShape({ ...cut, slots: undefined, pageCount: names }).candCap,
  )
  selection.dispose()
})

test('the flags hold the pages a cut lists, not each name kept, and grow with the slots', async () => {
  const run = await seatsOf(30, 8, 100),
    { cut, seats, cells } = run,
    names = flagShapeWords(dagFlagShape({ ...cut, slots: undefined }))
  const opened = flagWords(run)
  assert.ok(opened >= flagShapeWords(dagFlagShape(cut)))
  assert.ok(opened < names, `${opened} words, ${names} for each name`)
  for (const cell of cells) seats.hold(cell)
  await made(run)
  const asked = flagWords(run)
  assert.ok(run.selection.commitGrownTables())
  assert.ok(asked > opened)
  assert.ok(asked >= flagShapeWords(dagFlagShape(cut)), 'every page of the slots taken listed')
  const flags = run.gpu.textures.findLast(({ label }) => label === FLAG_TABLE.label)
  assert.ok(
    groupsOf(run)
      .at(-1)!
      .some(({ resource }) => viewTexture(resource as GPUTextureView) === flags),
    'the flags in place',
  )
  run.selection.dispose()
})

for (const [what, first] of [
  ['the flags held', undefined],
  ['no flags held', 64],
] as const)
  test(`caps the lists take while slots are made, which move ${what}, hold the pages of the slots too`, async (t) => {
    slowly(t)
    const run = await seatsOf(30, 8, 100),
      { cut, seats, cells, selection } = run,
      most = { nodes: 1 << 20, candidates: 1 << 22, visible: 1 << 20 },
      // As many as the slots held list: more caps lay out the same flags.
      listed = first ?? dagFlagShape(cut, most).candCap
    selection.holdLists({ ...most, candidates: listed })
    await made(run)
    selection.commitGrownTables()
    for (const cell of cells) seats.hold(cell)
    let steps = 0
    await made(run, () => {
      // The flags made, the tables filled.
      if (++steps === 6) selection.holdLists(most)
    })
    assert.ok(steps > 6, `${steps} steps`)
    assert.ok(selection.commitGrownTables())
    await made(run)
    assert.ok(selection.commitGrownTables(), 'laid out again')
    assert.ok(flagWords(run) >= flagShapeWords(dagFlagShape(cut, most)))
    selection.dispose()
  })

test('a refusal is forgotten once the device holds less memory', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { gpu, seats, cells } = run
  installGpuDeviceLedger(gpu.device)
  const usage = GPUBufferUsage.COPY_DST,
    other = gpu.device.createBuffer({ label: 'another table', size: 1 << 24, usage }),
    asked = refusing(run)
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  assert.ok(seats.owed > 0)
  await made(run)
  assert.ok(asked.count > 0)
  assert.equal(seats.owed, 0, 'refused')
  other.destroy()
  assert.ok(seats.owed > 0, 'asked again')
  const { count } = asked
  await made(run)
  assert.ok(asked.count > count)
  assert.equal(seats.owed, 0, 'refused again, once')
  run.selection.dispose()
})

test('memory that comes and goes between two images asks no growth again', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { gpu, seats, cells, selection, dispatch } = run
  installGpuDeviceLedger(gpu.device)
  refusing(run)
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  let growths = 0
  for (let image = 0; image < 20; image++) {
    dispatch()
    growths += Number(!!selection.growing)
    // Held as the growth is refused, let go before the next image asks.
    const other = gpu.device.createBuffer({ size: 1 << 24, usage: GPUBufferUsage.COPY_DST })
    while (selection.growing) await yieldToEventLoop()
    other.destroy()
  }
  assert.equal(growths, 1)
  selection.dispose()
})

test('a refusal is forgotten once the budget admits more', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { gpu, seats, cells } = run
  let limit = 1 << 28
  installGpuDeviceLedger(gpu.device, { limit: () => limit })
  refusing(run)
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  await made(run)
  assert.equal(seats.owed, 0, 'refused')
  limit += 1 << 10
  assert.equal(seats.owed, 0, 'no room for more')
  limit += 1 << 24
  assert.ok(seats.owed > 0, 'asked again')
  run.selection.dispose()
})

test('a growth that fails as it is filled frees every table it made', async () => {
  const run = await seatsOf(seedOf(5), 4),
    { gpu, seats, cells, selection } = run,
    held = [gpu.buffers.length, gpu.textures.length],
    bytes = selection.gpuBytes
  for (const cell of cells.slice(0, 4)) seats.hold(cell)
  const { device } = gpu,
    encoder = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    if (gpu.buffers.length > held[0] && descriptor?.label?.endsWith('growth'))
      throw new Error('a copy failed')
    return encoder(descriptor)
  }
  await made(run)
  device.createCommandEncoder = encoder
  const beside = [...gpu.buffers.slice(held[0]), ...gpu.textures.slice(held[1])]
  assert.ok(beside.length >= 5, `${beside.length} made`)
  for (const table of beside) assert.ok(gpu.destroyed.includes(table), `${table.label} freed`)
  assert.equal(selection.commitGrownTables(), false)
  assert.equal(selection.gpuBytes, bytes)
  assert.equal(seats.owed, 0, 'not asked again at the next image')
  selection.dispose()
})
