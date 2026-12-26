// The meshes' fields that land while a source waits to join (`meshLight.ts`): its pages, collected
// before, say whether their mesh has one as those of a session opened with them do; and the files a
// session reads stop with its engine, no signal of the session's own needed (#1807).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createMeshFiles, type MeshFile } from '../../lighting/meshFiles.ts'
import { landed } from '../../lighting/meshLight.fixture.ts'
import { startGrownCut } from '../growth/grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { session } from './appendSession.fixture.ts'

const FIELDS = [{ mesh: 7, hlodCell: false, mips: [] }] as unknown as MeshField[]

/** The flags of the last root's pages once a source joined whose mesh's fields went from `before`
 *  to `after` while it waited. */
async function joinedAcross(before: MeshField[], after: MeshField[]) {
  const world = await session(1)
  try {
    const { rt } = world
    landed(rt, { fields: before, imprints: [] })
    assert.equal((await world.add(1)).refused, undefined)
    landed(rt, { fields: after, imprints: [] })
    startGrownCut(rt)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'the root joined the cut')
    return rt.layout.selectionRoots.at(-1)!.pages.map((page) => page.distanceField)
  } finally {
    world.dispose()
  }
}

test('a root whose mesh’s field landed while it waited to join says it has one', async () => {
  assert.deepEqual(await joinedAcross([], FIELDS), [true])
  assert.deepEqual(await joinedAcross(FIELDS, []), [false], 'and none where it left meanwhile')
})

test('an engine closed stops the reads of its meshes’ files, its session given no signal', async () => {
  const signals: AbortSignal[] = []
  const meshFiles = createMeshFiles(
    [
      { base: 'opened/', offset: 0 },
      { fields: [], imprints: [] },
    ],
    {
      read: (_, signal) => (signals.push(signal), new Promise(() => {})),
      refused: () => {},
    },
  )
  const world = await session(1, undefined, undefined, { meshFiles })
  try {
    meshFiles.follow([{ base: 'joined/', offset: 1 } as MeshFile])
    assert.equal(signals[0].aborted, false)
    world.rt.closer.abort()
    assert.equal(signals[0].aborted, true)
  } finally {
    world.dispose()
  }
})
