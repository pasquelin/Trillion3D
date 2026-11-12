// A material written into and out of the blend pass again and again in a running session
// (`classMoveParked.ts`): the move back draws the generation the source parked in that class again,
// in the write itself, no join; toggles hold one generation per class, never one per write; the
// source let go, the generations it parked let go of their pages' bytes.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { notDrawn } from '../hidden.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'

test('the move back draws the parked generation again in the write itself, no join', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  const [opened, blended] = rt.layout.selectionRoots
  const [item] = rt.blendState.blendGpu
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  // Before any image: no join in flight, the opened generation drawn, the blended one parked.
  assert.equal(census(rt).moves, 0, 'no join')
  assert.ok(!opened.retired && !opened.parked, 'the opened generation drawn again')
  assert.ok(blended.retired && blended.parked, 'the blended one parked')
  assert.equal(notDrawn(item), true, 'its item drawn no more')
  assert.equal(source.rows!.blended, undefined, 'no item reads its row')
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'and blended again')
  assert.equal(census(rt).moves, 0, 'no join')
  assert.ok(opened.retired && !blended.retired && !blended.parked, 'the blended one drawn')
  assert.equal(notDrawn(item), false, 'its item drawn again')
  assert.equal(source.rows!.blended, true, 'its item reads its row')
})

test('toggled blended and opaque four times, a source holds one generation per class, never one per write', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface)])
  const before = census(rt)
  for (let toggle = 0; toggle < 4; toggle++) {
    writeMode(rt, [surface], 'blend', 0.5)
    await imagesUntil(rt, () => still(rt))
    writeMode(rt, [surface], 'opaque')
    await imagesUntil(rt, () => still(rt))
  }
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired, after.items], [1, 0, 1, 0])
  assert.equal(after.records, before.records * 2, 'two generations, whatever the writes')
  assert.equal(rt.blendState.blendGpu.length, 1, 'one item made, the transparent table as long')
})

test('a source let go after its move landed lets go of the bytes the generation it parked held', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const [opened] = rt.layout.selectionRoots
  assert.ok(
    opened.pages.some((rec) => rec.array),
    'its pages read',
  )
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  assert.ok(opened.retired, 'the opened generation parked')
  source.rows!.live[0] = 0
  releaseWebgpuPlacements(rt, source)
  assert.ok(
    opened.pages.every((rec) => rec.array === undefined),
    'no byte held by its records',
  )
})
