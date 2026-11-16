// T3 for the decals: their code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), their
// family served by the test behind a gate. A session whose scene holds a decal from its opening ends
// its preparation once the code arrived, and lays the decal and adds its emission in its first
// image; a decal added once its frames run is drawn without its code, no frame waiting for it, a
// page's read waiting for it and reading the decal drawn once it arrived; once the code arrived after
// the preparation, the frame's entry asks the programs of a decal no image draws, out of view, so the
// image it comes into view in finds them made; a scene that holds none never loads it. What waits is read on the compile ledger of the session's own handle of the
// device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import {
  draw,
  litSession,
  preparationWaiting,
  readWaitsForCode,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { decalPasses, drawnUntil, firstImage, withSign } from './decalSession.fixture.ts'
import { loadDecalCode } from './kit.fixture.ts'
import { placed } from './decalRuntime.fixture.ts'

/** The name the decals' code is tracked under on the compile ledger (`run.ts`, `CODE_LABELS`). */
const CODE = 'decals code'

test('a session whose scene holds a decal ends its preparation once its code arrived, and draws it from its first image', async () => {
  const served = servedFamily('decals', loadDecalCode)
  const session = litSession({ sceneDecals: withSign() })
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    const first = await firstImage(session)
    assert.equal(first.composed, true, 'an image drawn')
    assert.ok(first.laid > 0, 'the decal laid in the first image')
    assert.ok(first.emitted > 0, 'and its emission added')
  } finally {
    session.close()
    served.restore()
  }
})

test('a decal added once the frames run is drawn without its code, never held, and a read waits for its code and reads it drawn', async () => {
  const served = servedFamily('decals', loadDecalCode)
  const decals = createSceneDecalStore()
  const session = litSession({ sceneDecals: decals })
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    assert.equal(served.asked(), 0, 'no decal: its code never asked')
    decals.add({ id: 'sign', emissive: [1, 1, 1] })
    session.backend.refreshFogVolumes()
    const drawn = session.drawnImages()
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(
        decalPasses(session).laid,
        0,
        'drawn without the decal while its code is on its way',
      ),
    )
    assert.ok(served.asked() > 0, 'its code asked')
    assert.ok(session.drawnImages() > drawn, 'the frames went on')
    await drawnUntil(session, () => decalPasses(session).emitted > 0)
    assert.ok(decalPasses(session).laid > 0, 'laid once its code arrived')
    assert.ok(decalPasses(session).emitted > 0, 'and its emission added')
  } finally {
    session.close()
    served.restore()
  }
})

test('a session whose scene never holds a decal runs its frames and never loads their code', async () => {
  const served = servedFamily('decals', loadDecalCode)
  served.open()
  const session = litSession({ sceneDecals: createSceneDecalStore() })
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.deepEqual([served.asked(), served.demand.arrived], [0, false])
    assert.ok(session.drawnImages() > 0)
    assert.equal(decalPasses(session).laid, 0)
  } finally {
    session.close()
    served.restore()
  }
})

test("a decal out of view, added once the code arrived after the preparation, has its programs asked by the frame's entry", async () => {
  const served = servedFamily('decals', loadDecalCode)
  served.open()
  const decals = createSceneDecalStore()
  const session = litSession({ sceneDecals: decals })
  /** The decals' pipelines the session's device made: its fade, lay and emission (`decalGpu.ts`). */
  const programs = () =>
    session.gpu.renderPipelines.filter(({ label }) => label?.includes('Trillion3D decals ')).length
  try {
    await session.backend.prepare()
    await draw(session.backend, 2)
    // Far beside the view: no image lays it, so no encode asks its programs (`drawOf`).
    decals.add({ id: 'away', matrix: placed(1000), emissive: [1, 1, 1] })
    session.backend.refreshFogVolumes()
    await drawnUntil(session, () => programs() >= 3)
    assert.ok(served.demand.arrived, 'its code arrived after the preparation')
    assert.equal(programs(), 3, 'its fade, lay and emission asked at the entry')
    assert.equal(decalPasses(session).laid, 0, 'none laid: out of view')
  } finally {
    session.close()
    served.restore()
  }
})
