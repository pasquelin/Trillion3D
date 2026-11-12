// The cut of a session that draws copies of models' instances takes its variant that culls a copy at
// its whole copy's centre once made, off the frame, over the placements' records the session names;
// its group follows those records when a growth remakes them, and is made again for nothing else —
// named the same records at every image, it makes nothing; a cut let go while it is made never takes
// it. A cut never named any runs the plain text and layout (`shader/copyCullIdentity.test.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from './placement/placementTree.fixture.ts'
import { createGpuDagSelection } from './selection/selection.ts'
import { packDagSelection } from './pack/pack.ts'
import { hostStretches } from './hostStretches.fixture.ts'
import { cutRecordsBound } from './shader/copyCull.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { leastHeapGrowth } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

/** A cut over a small field on a fake device, and what the device made. */
async function cutOnFake() {
  installGpuGlobals()
  const roots = placementField(4, 2),
    packed = packDagSelection(roots)
  const fake = fakeDevice({ ...BACKEND, packed })
  const selection = (await createGpuDagSelection(fake.device, packed, {
    roots: hostStretches(packed),
  }))!
  return { fake, selection }
}

/** The tasks a making in flight waits on, let run: bounded. */
async function settle() {
  for (let k = 0; k < 50; k++) await new Promise((resolve) => setImmediate(resolve))
}

/** Whether the device was given the copies' text of the cut. */
const copiesText = (fake: Awaited<ReturnType<typeof cutOnFake>>['fake']) =>
  fake.computePipelines.some(({ compute }) =>
    (compute.module as unknown as { code: string }).code.includes('copyCullPoint(w)'),
  )

test('a cut named no records runs the text and the layout it ran before copies', async () => {
  const { fake } = await cutOnFake()
  await settle()
  assert.equal(copiesText(fake), false)
  assert.deepEqual(cutRecordsBound(fake.bindGroups), [])
})

test('named the records, the cut takes its copies’ variant once made, its group over them; again, nothing more', async () => {
  const { fake, selection } = await cutOnFake()
  const records = { label: 'records' } as unknown as GPUBuffer
  selection.drawCopies(records)
  await settle()
  assert.equal(copiesText(fake), true, 'the copies’ text compiled')
  const bound = cutRecordsBound(fake.bindGroups)
  assert.equal(bound.at(-1), records, 'its group over the records')
  const groups = fake.bindGroups.length
  selection.drawCopies(records)
  selection.drawCopies(records)
  await settle()
  assert.equal(fake.bindGroups.length, groups, 'the same records: no group made again')
  const pipelines = fake.computePipelines.length
  const grown = { label: 'grown records' } as unknown as GPUBuffer
  selection.drawCopies(grown)
  assert.equal(fake.bindGroups.length, groups + 1, 'remade records: one group, at once')
  assert.equal(cutRecordsBound(fake.bindGroups).at(-1), grown)
  await settle()
  assert.equal(fake.computePipelines.length, pipelines, 'and no text made again')
})

test('records remade while the variant is made are the ones its group binds once it runs', async () => {
  const { fake, selection } = await cutOnFake()
  const first = { label: 'first' } as unknown as GPUBuffer,
    second = { label: 'second' } as unknown as GPUBuffer
  selection.drawCopies(first)
  selection.drawCopies(second)
  await settle()
  assert.equal(cutRecordsBound(fake.bindGroups).at(-1), second)
})

test('named the same records at every image, the cut of copies makes nothing', async () => {
  const { fake, selection } = await cutOnFake()
  const records = { label: 'records' } as unknown as GPUBuffer
  selection.drawCopies(records)
  await settle()
  assert.equal(copiesText(fake), true, 'the variant made')
  const least = leastHeapGrowth(() => selection.drawCopies(records))
  assert.ok(least < 50_000, `${least} bytes over ten thousand images`)
})

test('a cut let go while its variant is made never takes it', async () => {
  const { fake, selection } = await cutOnFake()
  selection.drawCopies({ label: 'records' } as unknown as GPUBuffer)
  selection.dispose()
  const groups = fake.bindGroups.length
  await settle()
  assert.equal(fake.bindGroups.length, groups, 'no group made over the cut let go')
})
