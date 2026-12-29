// A material written into and out of the blend pass again and again in a running session
// (`classMoveParked.ts`): the move back draws the generation the source parked in that class again,
// in the write itself, no join — unless the source's rows grew since it parked it, which a join
// then covers —; toggles hold one generation per class, never one per write; the source let go,
// the generations it parked let go of their pages' bytes. A compaction of the ranks, the one a cut
// made beside makes as it is adopted included, keeps a parked generation at its new ranks.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  census,
  imagesUntil,
  movingSession,
  oneImage,
  retiresHeard,
  rowSource,
  still,
  surfaceOf,
  writeMode,
} from './classMove.fixture.ts'
import { notDrawn } from '../hidden.ts'
import { rootRankOfRow } from '../update.ts'
import { growPlacementRows } from '../rows/rows.ts'
import { webgpuPlacementApi } from '../growth/webgpuGrowth.ts'
import { drawSourceOf } from '../../geometry/selection/drawSource.ts'
import { rootBlends } from '../../geometry/selection/collectBlend.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { drawnBlendItems } from '../../blend/drawnItems.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { compactSession, compactionOf } from '../ranks/compactSession.ts'
import { growthInFlight } from '../growth/growthOf.ts'
import { compactionDue } from '../growth/grownCutStart.ts'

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

test('the last item the pass drew moved out of blend turns the pass off, and the move back turns it on', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface)])
  assert.equal(drawnBlendItems(rt.blendState), 0, 'opened opaque: the pass draws none')
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  assert.equal(drawnBlendItems(rt.blendState), 1, 'its item drawn')
  // The runs of the last image prepared.
  rt.blendState.runCount = 2
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'moved back, in the write')
  assert.equal(drawnBlendItems(rt.blendState), 0, 'no item drawn: no image prepares the pass')
  assert.equal(
    rt.blendState.runCount,
    0,
    'no run left for the water nor the translucent light volume',
  )
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'blended again, in the write')
  assert.equal(drawnBlendItems(rt.blendState), 1, 'its item drawn again: the pass prepared again')
  assert.equal(rt.blendState.retiredItems, 0, 'none of its items retired')
})

test('a generation parked has its deformation record written by no frame, and the one drawn again its own, cold', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface)])
  const { told, restore } = retiresHeard(rt)
  try {
    writeMode(rt, [surface], 'blend', 0.5)
    await imagesUntil(rt, () => still(rt))
    assert.deepEqual(told, [[0, true]], 'landed: the opened generation rests')
    writeMode(rt, [surface], 'opaque')
    assert.deepEqual(
      told.slice(1),
      [
        [1, true],
        [0, false],
      ],
      'the move back: the blended one rests, the opened one is written again',
    )
  } finally {
    restore()
  }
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

/** `surface` blended in `rt`, the move landed: the opened generation parked on one row. Then
 *  `source`'s rows grown by a second, live, as an owner grows them, landed too: the rows grown. */
async function blendThenGrow(
  rt: WebgpuPagesRuntime,
  surface: ReturnType<typeof surfaceOf>,
  source: ReturnType<typeof rowSource>,
) {
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  const rows = source.rows!,
    grown = growPlacementRows(rows, 2)
  grown.matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 0, 0, 1], 16)
  grown.live[1] = 1
  webgpuPlacementApi(rt).growPlacements(rows, grown)
  drawSourceOf(source.node!, { meshes: 7, primitives: 0, placements: grown })
  await imagesUntil(rt, () => still(rt))
  return grown
}

test('a generation parked before its rows grew is not taken back short of the new rows: the move back draws every row in its class', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const grown = await blendThenGrow(rt, surface, source)
  const drawn = (row: number) => {
    const roots = rt.layout.selectionRoots
    return roots[rootRankOfRow(roots, grown, row)]
  }
  assert.ok(drawn(1) && rootBlends(drawn(1)!), 'the new row drawn blended')
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  await imagesUntil(rt, () => still(rt))
  for (const row of [0, 1]) {
    const root = drawn(row)
    assert.ok(root && !root.retired && !rootBlends(root), `row ${row} drawn opaque`)
  }
  assert.equal(census(rt).live, grown.capacity, 'a live root a row, none short')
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

test('a generation parked before its rows grew, which no move back can draw again, lets go of its pages’ bytes at the next park', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const [opened] = rt.layout.selectionRoots
  await blendThenGrow(rt, surface, source)
  assert.ok(opened.retired && opened.pages.some((rec) => rec.array), 'parked, its bytes held')
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  await imagesUntil(rt, () => still(rt))
  assert.ok(
    opened.pages.every((rec) => rec.array === undefined),
    'short of the new row for good: its bytes let go',
  )
})

// Thirteen thousand copies of a mesh of thousands of pages listed the pages of each: hundreds of
// millions, past what an array holds, the frame lost after 21 s (#1606).
test('the pages of a source let go are let go once, whatever its placements', async () => {
  const source = rowSource(surfaceOf(), 40)
  const { rt } = await movingSession([source])
  const roots = rt.layout.selectionRoots,
    [rec] = roots[0].pages
  assert.ok(roots.length === 40 && roots.every(({ pages }) => pages === roots[0].pages))
  let cleared = 0
  Object.defineProperty(rec, 'array', { get: () => undefined, set: () => void cleared++ })
  releaseWebgpuPlacements(rt, source)
  assert.ok(cleared <= 2, `cleared ${cleared} times for 40 placements`)
  assert.ok(rec.left && roots.every(({ left }) => left))
})

test('the last blended source let go leaves the transparent pass: its items drawn no more, the pass off', async () => {
  const surface = surfaceOf(0.5)
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  assert.equal(drawnBlendItems(rt.blendState), 1, 'its item drawn')
  source.rows!.live[0] = 0
  releaseWebgpuPlacements(rt, source)
  assert.equal(drawnBlendItems(rt.blendState), 0, 'let go for good: the pass prepares nothing')
  assert.ok(rt.layout.selectionRoots[0].retired, 'its root parked for good')
  assert.ok(
    rt.layout.selectionRoots[0].left && rt.blendState.blendGpu[0].left,
    'its root and item let go',
  )
})

/** A session drawing a blended source of `rows` rows and a source whose surface was written blended
 *  then opaque — its blended generation parked, its root and its item the last —, the first source
 *  then let go. */
async function parkedBesideLetGo(rows: number) {
  const gone = rowSource(surfaceOf(0.5), rows),
    surface = surfaceOf(),
    source = rowSource(surface)
  const { rt } = await movingSession([gone, source])
  writeMode(rt, [surface], 'blend', 0.5)
  await imagesUntil(rt, () => still(rt))
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  const roots = rt.layout.selectionRoots,
    blended = roots.at(-1)!,
    item = rt.blendState.blendGpu.at(-1)!
  gone.rows!.live.fill(0)
  releaseWebgpuPlacements(rt, gone)
  return { rt, surface, roots, blended, item }
}

/** The parked generation's root second and its item first once the ranks were compacted: the move
 *  back draws them again, in the write. */
async function drawnAgain({ rt, surface, roots, blended, item }: Parked) {
  assert.deepEqual([roots.indexOf(blended), rt.blendState.blendGpu.indexOf(item)], [1, 0])
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'drawn again, in the write')
  assert.ok(!blended.retired && !item.retired, 'the parked generation and its item drawn again')
  assert.equal(drawnBlendItems(rt.blendState), 1)
  await oneImage(rt)
}

type Parked = Awaited<ReturnType<typeof parkedBesideLetGo>>

test('a compaction of the ranks keeps a parked generation at its roots’ and items’ new ranks: the move back draws it again', async () => {
  const parked = await parkedBesideLetGo(1)
  const { rt, roots } = parked
  compactSession(rt, compactionOf(rt, new Set(roots.filter((root) => !root.left))))
  await drawnAgain(parked)
})

test('a generation parked is drawn again after the cut made beside for the roots let go took the session’s ranks', async () => {
  const parked = await parkedBesideLetGo(64)
  const { rt, roots } = parked
  // They outnumber the two generations that stay: a cut is made beside, no root joining.
  await imagesUntil(rt, () => roots.length === 2 && !growthInFlight(rt.growth))
  assert.equal(compactionDue(rt), false)
  await drawnAgain(parked)
})
