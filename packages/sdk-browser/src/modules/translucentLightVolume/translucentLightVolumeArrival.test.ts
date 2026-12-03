// The translucent light volume's code arriving in a session (`frame/slots/run.ts`,
// `askPassSlots`), its family served by the test behind a gate: a session whose scene holds a pane
// lit from the volume ends its preparation once the code arrived, its first images built with the
// volume at the frame's `beforeSky` point, before the transparents that read it; a world that comes to make it later — its setting written on — draws on without it, no
// frame held, and a page's read waits for the code; a scene with no surface lit from it, or with the
// setting off, never loads it; the code's release gives back all it holds, destroyed at once outside
// a frame. What waits is read on the compile ledger of the session's own handle of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  preparationWaiting,
  readWaitsForCode,
  servedFamily,
} from '../../frame/slots/passSlot.fixture.ts'
import { TRANSPARENTS_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { loadTranslucentLightVolumeCode } from './kit.fixture.ts'
import { volumeSession } from './volumeSession.fixture.ts'

/** The round of its code on the compile ledger (`askPassSlots`). */
const CODE = 'translucentLightVolume code'

/** The volume's own compute pass as the kit's device records it (`TRANSLUCENT_LIGHT_VOLUME_PASS`). */
const VOLUME = 'compute Trillion3D translucent light volume'

/** Images of `session` drawn a millisecond apart, so what its code asks lands, until the volume is
 *  built or fifty of them. */
async function untilBuilt(session: ReturnType<typeof volumeSession>) {
  for (let image = 0; image < 50 && session.volumeCommands() === 0; image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
}

test('a session whose pane is lit from the volume ends its preparation once the code arrived, and builds the volume', async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  const session = volumeSession()
  try {
    const { preparing } = await preparationWaiting(session, CODE)
    served.open()
    await preparing
    await session.draw(3)
    assert.ok(session.volumeCommands() > 0, 'the volume is built')
    assert.ok(session.alive() > 0, 'its textures held')
    // The code builds it at the `beforeSky` point, not at its spheres' `overTransparents`: in the
    // last image, before the transparents lit from it.
    const { commands } = session.gpu
    assert.ok(
      commands.lastIndexOf(VOLUME) < commands.lastIndexOf(`render ${TRANSPARENTS_PASS}`),
      'built before the transparents',
    )
  } finally {
    await session.close()
    served.restore()
  }
})

test('a world that comes to make the volume draws on without its code, and a read waits for the code', async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  // The volume switched off: the preparation ends with no code asked.
  const session = volumeSession({ translucentLightVolume: false })
  try {
    await session.backend.prepare()
    await session.draw(2)
    assert.equal(served.tries(), 0, 'switched off: nothing fetched')
    session.switchVolume(true)
    await readWaitsForCode(session, served, CODE, () =>
      assert.equal(session.volumeCommands(), 0, 'no volume while its code is on its way'),
    )
    await untilBuilt(session)
    assert.ok(session.volumeCommands() > 0, 'the volume is built once its code arrived')
  } finally {
    await session.close()
    served.restore()
  }
})

test('the cells the surfaces read are marked through the call the code lends the light step, its marks emptied each image', async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  served.open()
  const session = volumeSession({ translucentLightVolumeMarkVoxels: true })
  try {
    await session.backend.prepare()
    await untilBuilt(session)
    for (let image = 0; image < 50 && session.dispatched('clearMain') === 0; image++) {
      await session.draw(1)
      await new Promise((land) => setTimeout(land, 1))
    }
    assert.ok(
      session.dispatched('clearMain') > 0,
      'the marks prepared (`translucentLightVolumeMarks`)',
    )
  } finally {
    await session.close()
    served.restore()
  }
})

test("a scene with no surface lit from the volume runs its frames and never loads the volume's code", async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  served.open()
  const session = volumeSession({}, false)
  try {
    await session.backend.prepare()
    await session.draw(3)
    assert.equal(served.tries(), 0, 'its family never loaded')
    assert.deepEqual([session.volumeCommands(), session.alive()], [0, 0])
  } finally {
    await session.close()
    served.restore()
  }
})

test('the release gives back every view’s volume, destroyed at once outside a frame; nothing held, it answers so', async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  served.open()
  const session = volumeSession()
  try {
    await session.backend.prepare()
    await session.draw(3)
    assert.ok(session.alive() > 0, 'held')
    assert.equal(session.backend.releasePassSlot('translucentLightVolume'), true, 'it held some')
    assert.equal(session.alive(), 0, 'all given back')
    assert.equal(session.rt.gpu.translucentLightVolume, undefined, 'the view holds none')
    assert.equal(session.backend.releasePassSlot('translucentLightVolume'), false, 'nothing left')
  } finally {
    await session.close()
    served.restore()
  }
})
