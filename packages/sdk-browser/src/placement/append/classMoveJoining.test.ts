// A material written into the blend pass while a source's first join is on its way (`classMove.ts`):
// its records may be collected in the class it wore before the write; it moves once its roots
// joined, as any source the session draws, and never stays in the class the write left.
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
import { addWebgpuPlacements } from './webgpuAppend.ts'
import { primitive } from './appendSession.fixture.ts'

test('a source written blended once its first join collected it opaque draws blended once it joined', async () => {
  const { rt } = await movingSession([])
  const surface = surfaceOf()
  const joined = addWebgpuPlacements(rt, rowSource(surface), primitive(7, 'held'))
  // No image drawn: its join runs until its roots wait to join, collected opaque.
  for (let turn = 0; turn < 200 && !rt.growth?.roots.length; turn++)
    await new Promise((resolve) => setTimeout(resolve, 0))
  assert.ok(rt.growth?.roots.length, 'its opaque roots wait to join')
  assert.equal(writeMode(rt, [surface], 'blend', 0.5), undefined, 'taken')
  assert.equal(await joined, undefined, 'joined')
  await imagesUntil(rt, () => rt.layout.selectionRoots.length > 0 && still(rt))
  const after = census(rt)
  assert.deepEqual([after.live, after.blended, after.items], [1, 1, 1], 'drawn blended, once')
})
