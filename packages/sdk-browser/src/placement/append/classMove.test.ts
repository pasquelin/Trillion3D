// A material moved into or out of the blend pass in a running session (`classMove.ts`): each source
// wearing it joins again in its new class, the old one drawn until then; in the step the new
// generation lands the old one is parked for good and its items drawn no more — never both drawn,
// never neither. The last write wins, and a move a later write overtook before it joined leaves
// nothing behind.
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
import { rootRankOfRow } from '../update.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'

test('a source moved into blend draws blended from the image its records join, its opaque ones parked for good', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const [opened] = rt.layout.selectionRoots
  assert.deepEqual([census(rt).live, census(rt).blended, census(rt).items], [1, 0, 0])
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  // Until its new records join, the source draws as it did.
  assert.deepEqual([census(rt).live, census(rt).blended, census(rt).moves], [1, 0, 1])
  assert.equal(opened.parked, false, 'the opaque generation draws meanwhile')
  await imagesUntil(rt, () => still(rt))
  const after = census(rt)
  assert.deepEqual(
    [after.live, after.blended, after.retired, after.items],
    [1, 1, 1, 1],
    'one generation drawn, blended, and one item of it',
  )
  assert.ok(opened.retired && opened.parked, 'the opaque one parked for good')
  assert.equal(source.rows!.blended, true, 'its row read by the blend item')
})

test('a source moved out of blend leaves the blend pass: its item drawn no more, its row no blended one', async () => {
  const surface = surfaceOf(0.5)
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const [item] = rt.blendState.blendGpu
  assert.deepEqual([census(rt).blended, census(rt).items], [1, 1])
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  assert.equal(notDrawn(item), false, 'the blended generation draws meanwhile')
  await imagesUntil(rt, () => still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired, after.items], [1, 0, 1, 0])
  assert.equal(notDrawn(item), true, 'its item drawn no more')
  assert.equal(source.rows!.blended, undefined, 'no item reads its row')
  assert.equal(drawnBlendItems(rt.blendState), 0, 'the pass, which draws none, is prepared no more')
})

test('back and forth before the first move joined: the last write wins and nothing is left behind', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface)])
  const before = census(rt)
  // Written twice before the move's first wait ends: overtaken before the catalogue takes it.
  writeMode(rt, [surface], 'blend', 0.5)
  writeMode(rt, [surface], 'opaque')
  await imagesUntil(rt, () => still(rt))
  assert.deepEqual(census(rt), before, 'records, entries, copies, roots and items as they were')
  // Three writes ending blended: the move in flight is the one the last write asks, and lands.
  writeMode(rt, [surface], 'blend', 0.5)
  writeMode(rt, [surface], 'opaque')
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired, after.items], [1, 1, 1, 1])
  assert.equal(after.records, before.records * 2, 'one generation more, no other')
})

test('a move overtaken once its records joined lands left out: the old class drawn, its row its own', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const before = census(rt)
  const deformation = rt.vis.deformation!,
    retire = deformation.retire
  const told: [number, boolean][] = []
  deformation.retire = (rank: number, retired: boolean) => {
    told.push([rank, retired])
    retire(rank, retired)
  }
  try {
    writeMode(rt, [surface], 'blend', 0.5)
    // No image drawn: its join runs until its roots wait to join, past the catalogue.
    for (let turn = 0; turn < 200 && !rt.growth?.roots.length; turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.ok(rt.growth?.roots.length, 'the blended generation waits to join')
    writeMode(rt, [surface], 'opaque')
    await imagesUntil(rt, () => still(rt))
  } finally {
    deformation.retire = retire
  }
  // The landed generation alone rests: the opened one, drawn throughout, is never parked and
  // written again cold — an animated drawable would lose its last pose.
  assert.deepEqual(told, [[1, true]], 'only the generation left out rests')
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired, after.items], [1, 0, 1, 0])
  assert.equal(after.records, before.records * 2, 'its records kept, parked: the tables only grow')
  const rank = rootRankOfRow(rt.layout.selectionRoots, source.rows!, 0)
  assert.equal(rank, 0, 'its row reads the opened root')
  assert.equal(source.rows!.blended, undefined, 'no item reads its row')
})

test('two sources wearing one surface both move, each by a join of its own', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface), rowSource(surface)])
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined)
  assert.equal(census(rt).moves, 2, 'one move a source')
  await imagesUntil(rt, () => still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired, after.items], [2, 2, 2, 2])
})
