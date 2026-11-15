// T3 for the decals: their code arriving in a session (`frame/slots/run.ts`, `askPassSlots`), their
// family served by the test behind a gate. A session whose scene holds a decal from its opening ends
// its preparation once the code arrived, and lays the decal and adds its emission in its first
// image; a decal added once its frames run is drawn from an image after its code arrived, the frames
// going on without it meanwhile, none waiting for the code; a scene that holds none never loads it.
// What waits is read on the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createSceneDecalStore } from '../../../../sdk-core/src/scene/decal/store.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { decalPasses, drawnUntil, withSign } from './decalSession.fixture.ts'
import { loadDecalCode } from './kit.fixture.ts'

test('a session whose scene holds a decal ends its preparation once its code arrived, and draws it from its first image', async () => {
  const served = servedFamily('decals', loadDecalCode)
  const session = litSession({ sceneDecals: withSign() })
  try {
    let prepared = false
    const preparing = session.backend.prepare().then(() => void (prepared = true))
    // The preparation reaches the frame's asks (`finishPreparation`) after its earlier steps.
    const asked = () => session.waitedFor().includes('decals code')
    for (let waited = 0; waited < 2000 && !asked(); waited++) await turn()
    assert.ok(asked(), 'the frames wait for the code')
    for (let waited = 0; waited < 50; waited++) await turn()
    assert.equal(prepared, false, 'the preparation waits for the code')
    served.open()
    await preparing
    await drawnUntil(session, () => session.drawnImages() > 0)
    assert.equal(session.drawnImages(), 1, 'its first image')
    assert.deepEqual(
      decalPasses(session),
      { laid: 1, emitted: 1 },
      'the decal laid and its emission added in its first image',
    )
  } finally {
    session.close()
    served.restore()
  }
})

test('a decal added once the frames run is drawn after its code arrived, the frames going on without it meanwhile', async () => {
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
    await draw(session.backend, 3)
    assert.ok(served.asked() > 0, 'its code asked')
    assert.equal(session.waitedFor().includes('decals code'), false, 'no frame waits for it')
    assert.ok(session.drawnImages() > drawn, 'the frames go on')
    assert.equal(decalPasses(session).laid, 0, 'drawn without the decal while its code is on its way')
    served.open()
    await served.demand.load()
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
