// What a class move does not do (`classMove.ts`): a move the session cannot take is refused by
// name before any write, or, refused as its source joins again, leaves the old class drawn and is
// said on the engine's diagnostic channel; a source let go while its move is in flight is moved no
// more; and a session no move reached holds nothing of one and walks nothing for one.
import { setTimeout as pause } from 'node:timers/promises'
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
import { blendRefusal } from '../../blend/growth.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { pendingClassMoves } from './classMoves.ts'
import { landedClassMoves } from './classMoveSettle.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { AlphaChange, SurfaceAssignment } from '../engineSceneUpdates.ts'
import { webgpuMaterialClassRefusal } from '../../frame/io/refreshMaterials.ts'
import { VIS_TRIANGLE_MASK } from '../../visibility/visWords.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

test('a move into a blend pass the session was refused is refused by name, nothing written', async () => {
  const surface = surfaceOf()
  const { rt } = await movingSession([rowSource(surface)])
  const before = census(rt)
  rt.vis.blendPipelines = undefined
  const refused = blendRefusal(rt)
  assert.ok(refused)
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), refused)
  assert.equal(surface.transparent, false, 'nothing written')
  assert.deepEqual(census(rt), before, 'no move, the old class drawn')
})

test('a source its compile cut into the blend pass is refused leaving it by name, written or given an opaque surface', () => {
  const surface = surfaceOf(0.5)
  const source = rowSource(surface)
  const rt = {
    context: { draws: [source] },
    setup: { collector: { primitiveOf: () => ({ pass: 'clustered-blend' }) } },
    vis: { blendPipelines: {} },
  } as unknown as WebgpuPagesRuntime
  const refusal = (alpha: AlphaChange) => webgpuMaterialClassRefusal(rt, alpha) ?? ''
  const compiled = /compiled into the blended pass/
  assert.match(refusal({ surfaces: [surface], from: 'blend', to: 'opaque' }), compiled)
  const opaque = surfaceOf()
  const given: SurfaceAssignment = {
    surfaces: [opaque],
    from: 'blend',
    to: 'opaque',
    meshes: new Map([[source, opaque]]),
  }
  assert.match(refusal(given), compiled, 'given an opaque surface')
  assert.equal(refusal({ surfaces: [surface], from: 'opaque', to: 'blend' }), '', 'blended still')
})

test('a move the catalogue refuses as its source joins again keeps the old class, said by name', async () => {
  const surface = surfaceOf()
  const { rt, events } = await movingSession([rowSource(surface)])
  const before = census(rt)
  // A page wider than a visibility identifier addresses, from now on: what the join of its new
  // records meets, the records collected from it again.
  const [page] = rt.context.metadata.primitives.find((drawn) => drawn.mesh === 7)!.pages as {
    count: number
  }[]
  const { count } = page,
    most = 3 * (VIS_TRIANGLE_MASK + 1),
    wide = most + 3
  page.count = wide
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken before any join')
  await stepUntil(() => !pendingClassMoves(rt)?.size, 50, pause, 0)
  page.count = count
  await imagesUntil(rt, () => still(rt))
  assert.deepEqual(census(rt), before, 'the opaque generation drawn, nothing joined')
  const said = events.filter((event) => event.phase === 'material-class-move')
  assert.equal(said.length, 1, 'said once, by name')
  assert.equal(
    said[0].context.reason,
    `a page wider than a visibility identifier addresses (held: ${wide} corners, ${most} at most)`,
    'the page named, its corners against what an identifier addresses',
  )
})

test('a move whose items the transparent pass does not take keeps the old class, said once and asked no more', async () => {
  const surface = surfaceOf()
  const { rt, events } = await movingSession([rowSource(surface)])
  // From now on the pass takes no item: what its growth meets is said on `blend-growth-failed`.
  rt.blendState.blendGpu = Object.freeze([]) as unknown as typeof rt.blendState.blendGpu
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken before any join')
  // Asked again at each landing, the move would never let the session stand still.
  await imagesUntil(rt, () => still(rt))
  const said = events.filter((event) => event.phase === 'material-class-move')
  assert.equal(said.length, 1, 'said once')
  assert.equal(said[0].context.reason, 'the transparent pass did not take its items')
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.retired], [1, 0, 1], 'the opaque one drawn')
})

test('a source let go while its move is in flight is moved no more, and nothing of it held again', async () => {
  const surface = surfaceOf()
  const source = rowSource(surface)
  const { rt } = await movingSession([source])
  const records = census(rt).records
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined)
  // Its owner parks its row and lets it go before the move's first wait ends.
  source.rows!.live[0] = 0
  releaseWebgpuPlacements(rt, source)
  await imagesUntil(rt, () => still(rt))
  assert.equal(census(rt).records, records, 'no generation joined')
  assert.ok(!rt.setup.coverUrls.has('held'), 'its pages held by no cover again')
})

test('a session no move reached holds nothing of one and walks nothing for one', async () => {
  const surface = surfaceOf()
  // Its source joined and landed as any: no table of moves made for it.
  const { rt } = await movingSession([rowSource(surface)])
  let walked = 0
  const draws = rt.context.draws
  ;(rt.context as { draws: readonly DrawSource[] }).draws = new Proxy(draws, {
    get: (target, key, receiver) => (walked++, Reflect.get(target, key, receiver)),
  })
  // Between opaque and masked, and back: moved in place, no source asked.
  assert.equal(writeMode(rt, [surface], 'mask'), undefined)
  assert.equal(writeMode(rt, [surface], 'opaque'), undefined)
  assert.equal(walked, 0, 'no source walked')
  ;(rt.context as { draws: readonly DrawSource[] }).draws = draws
  // The step that joins roots asks no move, nor walks them.
  let asked = 0
  const added = new Proxy([] as never[], {
    get: (target, key, receiver) => (asked++, Reflect.get(target, key, receiver)),
  })
  assert.equal(landedClassMoves(rt, added), undefined)
  assert.equal(asked, 0, 'the roots joining are not walked')
  assert.equal(pendingClassMoves(rt), undefined, 'no table of moves was ever made')
})
