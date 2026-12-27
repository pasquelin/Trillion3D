// The copies a join draws blended or transmissive are held by the session from before its waits
// (`joinCopied`): refused or thrown at any of them, it leaves none, as each join's are keyed by views
// of its own. One that throws once its roots wait for their cut keeps them: they are drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { rowSource } from './classMove.fixture.ts'
import { addWebgpuPlacements, joinCopied } from './webgpuAppend.ts'
import { primitive, session } from './appendSession.fixture.ts'
import { joinGrownRoots } from '../growth/webgpuGrowth.ts'

/** How the growth of the transparent pass ends for a join it fails. */
const PASS_FAILS = {
  refused: () => Promise.resolve(false),
  thrown: () => Promise.reject<boolean>(new Error('no memory')),
}
for (const [how, fails] of Object.entries(PASS_FAILS))
  test(`a blended join whose growth of the transparent pass is ${how} keeps no copy, and draws once it joins`, async () => {
    const world = await session(1)
    try {
      const { rt } = world,
        { pagedBlendCopies } = rt.setup,
        before = pagedBlendCopies.size
      rt.context.readPage = async () => new Uint32Array([0, 1, 2])
      const glass = () => rowSource(G.basicSurface({ transparent: true, opacity: 0.5 }), 1, 8)
      // The pass is on its way to its first mount as the join asks it.
      rt.blendState.mounting = fails()
      const ended = await addWebgpuPlacements(rt, glass(), primitive(8, 'fresh')).catch(String)
      rt.blendState.mounting = undefined
      assert.match(ended!, /the device refused the transparent pass|no memory/)
      assert.equal(pagedBlendCopies.size, before)
      assert.equal(await addWebgpuPlacements(rt, glass(), primitive(8, 'again')), undefined)
      assert.equal(pagedBlendCopies.size, before + 1)
    } finally {
      world.dispose()
    }
  })

test('a join that throws once its roots wait for their cut keeps the copies they draw', async () => {
  const world = await session(1, undefined, G.basicSurface({ transparent: true, opacity: 0.5 }))
  try {
    const { rt } = world,
      { pagedBlendCopies } = rt.setup,
      [drawn] = rt.layout.selectionRoots,
      root = { ...drawn, world: { elements: drawn.world.elements } }
    const joining = joinCopied(rt, [root], async (copies) => {
      joinGrownRoots(rt, [root], copies)
      throw new Error('no cut')
    })
    await assert.rejects(joining, /no cut/)
    assert.equal(pagedBlendCopies.get(root.world)?.length, 1)
    rt.growth!.roots.length = 0
    await assert.rejects(
      joinCopied(rt, [root], () => Promise.reject(new Error('no pool'))),
      /no pool/,
    )
    assert.ok(!pagedBlendCopies.has(root.world), 'gone where they do not')
  } finally {
    world.dispose()
  }
})
