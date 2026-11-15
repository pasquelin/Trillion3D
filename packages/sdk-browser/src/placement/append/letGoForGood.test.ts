// What a root let go for good (`classMoveParked.ts`, `letGoForGood`) lets go of at once, its rank
// held till the next compaction (`../ranks/compactSession.ts`), which runs only once as many roots
// left as stay, and 64: its local box, and with it the cards the surface cache made of that box for
// a primitive cut at run time (`fromBounds`, `../../lighting/surfaceCache/placements.ts`) — where a
// cell merged again and again held every merge's cards till then, some 2 KB a root. The root that
// stays keeps its own and draws on.
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { primitive } from './appendSession.fixture.ts'
import {
  emptySession,
  imagesUntil,
  oneImage,
  rowSource,
  still,
  surfaceOf,
} from './classMove.fixture.ts'
import { rootsOfRows } from '../update.ts'
import {
  cacheOf,
  disposeMade,
  placementsOf,
} from '../../lighting/surfaceCache/placements.fixture.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'

afterEach(disposeMade)

/** `source`'s root told to the surface cache's placements as a primitive cut at run time's, whose
 *  cards its box makes, then let go with its source: what reaches its box and those cards. In a
 *  call of its own: once it returns, the test names nothing of the root nor of the cache. */
function toldThenLetGo(rt: WebgpuPagesRuntime, source: DrawSource) {
  const roots = rt.layout.selectionRoots,
    [{ root }] = rootsOfRows(roots, source.rows!)
  root.runtime = true
  const cache = cacheOf(),
    placements = placementsOf([])
  placements.sync(cache, roots, 0, () => 1, true, 0)
  const [told] = cache.placements.values()
  assert.ok(told && cache.placements.size === 1, 'its cards told, the other root having none')
  const held = { box: new WeakRef(root.localBox!), cards: new WeakRef(told.mesh) }
  source.rows!.live[0] = 0
  releaseWebgpuPlacements(rt, source)
  assert.ok(root.left && rt.layout.rootsLeft === 1, 'let go for good, its rank held')
  // The roots read again as a whole: the root let go stands for no placement.
  placements.sync(cache, roots, 1, () => 1, true, 0)
  assert.equal(cache.placements.size, 0, 'no placement left')
  return held
}

// Mutant: the root let go keeping its local box, red.
test('a root let go for good lets go of its box and the cards made of it before any compaction; the root that stays draws on', async () => {
  const { rt } = await emptySession({}, undefined, { fresh: new Uint32Array([0, 1, 2]) })
  const kept = rowSource(surfaceOf()),
    gone = rowSource(surfaceOf(), 1, 8)
  assert.equal(await addWebgpuPlacements(rt, kept, primitive(7, 'held')), undefined, 'kept')
  assert.equal(await addWebgpuPlacements(rt, gone, primitive(8, 'fresh')), undefined, 'gone')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length === 2 && still(rt))
  const [{ root: stays }] = rootsOfRows(rt.layout.selectionRoots, kept.rows!),
    box = stays.localBox
  const held = toldThenLetGo(rt, gone)
  await oneImage(rt)
  assert.equal(rt.layout.selectionRoots.length, 2, 'no compaction: both ranks held')
  const collected = await collectUntil(() => !held.box.deref() && !held.cards.deref())
  assert.ok(collected, 'nothing reaches its box nor its cards')
  assert.ok(box && stays.localBox === box && !stays.left, 'the root that stays keeps its box')
  assert.ok(rt.context.draws.includes(kept), 'and is drawn')
})
