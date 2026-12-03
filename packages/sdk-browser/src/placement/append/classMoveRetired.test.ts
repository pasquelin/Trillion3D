// What reads the blended items beside the transparent pass skips those a class move retired
// (`classMoveParked.ts`), and reads them again once the move back draws them: the translucent
// light volume's readers, the deformed transparent clusters' rows.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import {
  census,
  imagesUntil,
  movingSession,
  rowSource,
  still,
  writeMode,
} from './classMove.fixture.ts'
import { readsVolume } from '../../materials/surface/blendLightSource.ts'
import { retire } from './classMoveParked.ts'
import { disposeWebgpuPages } from '../../frame/io/metrics.ts'
import { transparentCounts } from '../../frame/backend/state/transparentCounts.ts'

/** A lit glass: a blended surface of the default lit model, which the volume lights. */
const litGlass = () =>
  G.standardSurface({
    color: 0x00ff00,
    side: G.DOUBLE_SIDE,
    transparent: true,
    opacity: 0.5,
    blending: 'normal',
  })

test('a lit glass moved out of the blend pass is no reader of the translucent light volume any more, and one again once moved back', async () => {
  const surface = litGlass()
  const { rt } = await movingSession([rowSource(surface)])
  const [item] = rt.blendState.blendGpu
  assert.ok(readsVolume(item), 'a lit glass reads the volume')
  const table = rt.blendState.table!
  assert.equal(table.volumeReaders, 1)
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 0)
  // The frame asks the volume while a reader is counted: it was made again each other image.
  assert.equal(table.volumeReaders, 0, 'its retired item read by no frame')
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 1)
  assert.equal(table.volumeReaders, 1, 'drawn again: read again')
})

test('a session closed while a blended item is retired counts no transparent, none below zero', async () => {
  const surface = litGlass()
  const { rt } = await movingSession([rowSource(surface)])
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined, 'taken')
  await imagesUntil(rt, () => still(rt) && census(rt).blended === 0)
  await disposeWebgpuPages(rt)
  const { candidates, visibleMeshes } = transparentCounts(rt)
  assert.deepEqual([candidates, visibleMeshes], [0, 0])
})

// The rows the deformed transparent clusters read are written again at a park, without the parked
// items — no frame deforms what no pass draws —, as at a move back with them, where rows written
// meanwhile would leave the glass drawn again undeformed (`DeformedEntries.stale`).
test('a blended generation parked has the deformed transparent clusters’ rows written again without it', async () => {
  const { rt } = await movingSession([rowSource(litGlass())])
  const [root] = rt.layout.selectionRoots
  const rows = { stale: false },
    own = rt.vis.deformedEntries
  rt.vis.deformedEntries = rows as unknown as NonNullable<typeof rt.vis.deformedEntries>
  try {
    retire(rt, [{ roots: [{ root, rank: 0 }] }])
    assert.equal(rows.stale, true, 'written again without its items')
  } finally {
    rt.vis.deformedEntries = own
  }
})
