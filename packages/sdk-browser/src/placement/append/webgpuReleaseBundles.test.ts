// The bundles a primitive's pages are read through, as the last source of the primitive leaves a
// running session (`webgpuRelease.ts`): they leave the streamer's catalogue with it, but those
// another primitive of the manifest is read through, learnt from a count of the primitives naming
// each, which reads none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session, streamed } from './appendSession.fixture.ts'
import { releaseWebgpuPlacements } from './webgpuRelease.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { Primitive } from '../../../../sdk-core/src/contracts/geometry.ts'

/** `world` joined by a source of `brought`, its pages read by the host, then let go: what its
 *  streamer was told to forget meanwhile. */
async function joinedAndLetGo(world: Awaited<ReturnType<typeof session>>, brought: Primitive) {
  const { rt } = world
  const forgotten: string[] = []
  rt.context.readPage = async () => new Uint32Array([0, 1, 2])
  rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
  assert.equal((await world.join(1, brought)).refused, undefined)
  const [page] = rt.layout.selectionRoots.at(-1)!.pages
  assert.equal(page.streamUrl, brought.streams!.pages[0].url, 'its record asks for its bundle')
  releaseWebgpuPlacements(rt, page.drawSource!)
  return forgotten
}

// A cooked mesh's primitive is read through the bundles that carry its pages, admitted with it as
// it joined the manifest (`primitivePages`): let go with its last source, they leave the streamer's
// catalogue with it (`forgetPrimitivePages`), where its records' pages alone left it and each bundle
// stayed catalogued, its table bytes held, for the session. Mutants: the primitive leaving the
// manifest forgets none of its pages, red; a bundle a record let go asks for read still, red.
test("a source let go takes the bundles its primitive is read through out of the streamer's catalogue", async () => {
  const world = await session(1)
  try {
    const forgotten = await joinedAndLetGo(world, streamed(8, 'fresh', 'fresh-bundle'))
    assert.deepEqual(forgotten, ['fresh', 'fresh-bundle'], 'its page and its bundle, once each')
  } finally {
    world.dispose()
  }
})

// The primitives of one container share the bundles that carry their pages: one let go keeps those
// another primitive of the manifest is read through — forgotten, a join of it would read them
// through a catalogue that names them no more. Mutant: the manifest not walked for the bundles its
// other primitives are read through, red.
test('a source let go keeps the bundles another primitive of the manifest is read through', async () => {
  const world = await session(1)
  try {
    world.rt.context.metadata.primitives.push(streamed(9, 'other', 'shared-bundle'))
    const forgotten = await joinedAndLetGo(world, streamed(8, 'fresh', 'shared-bundle'))
    assert.deepEqual(forgotten, ['fresh'], 'its page alone, the bundle kept')
  } finally {
    world.dispose()
  }
})

// A primitive's leave learns which of its pages another primitive of the manifest is read through
// from a count of the primitives naming each (`manifestUrlCount`), which follows the manifest's
// joins and leaves: it reads its own pages alone, where it walked every other primitive's bundles,
// or all their pages — a cell merged again at each switch of a city's lamps walking every page of
// the city. A primitive counted (at the leave before its own) is counted out as it leaves. Mutants:
// the manifest walked at each leave, red; a primitive that leaves not counted out, red.
test("a source let go reads none of the manifest's other primitives, and its primitive is counted out", async () => {
  const world = await session(1)
  try {
    const { rt } = world
    let reads = 0
    const counted = (made: Primitive) => {
      const { pages, streams } = made
      return Object.defineProperties(made, {
        pages: {
          get() {
            reads++
            return pages
          },
        },
        streams: {
          get() {
            reads++
            return streams
          },
        },
      })
    }
    for (let k = 0; k < 4; k++)
      rt.context.metadata.primitives.push(counted(streamed(20 + k, `other-${k}`, 'shared-bundle')))
    // The first leave of the session counts the manifest's urls, once.
    await joinedAndLetGo(world, streamed(8, 'fresh', 'fresh-bundle'))
    const joined = async (made: Primitive) => {
      assert.equal((await world.join(1, made)).refused, undefined)
      return rt.layout.selectionRoots.at(-1)!.pages[0].drawSource!
    }
    const again = await joined(streamed(9, 'again', 'shared-bundle')),
      last = await joined(streamed(10, 'last', 'last-bundle'))
    const forgotten: string[] = []
    rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
    reads = 0
    releaseWebgpuPlacements(rt, again)
    assert.deepEqual(forgotten.splice(0), ['again'], 'its page alone, the others share its bundle')
    releaseWebgpuPlacements(rt, last)
    assert.deepEqual(forgotten, ['last', 'last-bundle'], 'counted by the leave before, counted out')
    assert.equal(reads, 0, 'no other primitive of the manifest read')
  } finally {
    world.dispose()
  }
})
