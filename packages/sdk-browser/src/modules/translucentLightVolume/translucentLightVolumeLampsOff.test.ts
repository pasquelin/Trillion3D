// The lights turned off (`directLights`, the debug panel's switch) light no cell of the translucent
// light volume: its frame lists no light for its first cascade, and on again the sun comes back (#1662).
import test from 'node:test'
import assert from 'node:assert/strict'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { settingsWritten } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { TRANSLUCENCY_FRAME } from '../../lighting/translucency/layout.ts'
import type { FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { words } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { loadTranslucentLightVolumeCode } from './kit.fixture.ts'
import { volumeSession } from './volumeSession.fixture.ts'

test('the lights turned off: the volume lists no light for its cells to take in; on again, the sun', async () => {
  const served = servedFamily('translucentLightVolume', loadTranslucentLightVolumeCode)
  const session = volumeSession()
  try {
    served.open()
    await session.backend.prepare()
    const { gpu, context } = session
    /** The lights the last frame of the volume listed in its first cascade (`TRANSLUCENCY_FRAME`'s `lists`). */
    const listed = () => {
      const frame = gpu.buffers.findLast(
        ({ label }) => label === 'Trillion3D translucent light volume frame',
      )!
      return words((frame as unknown as FakeBuffer).data)[TRANSLUCENCY_FRAME.at.lists + 1]
    }
    const write = (directLights: boolean) => {
      Object.assign(context, { directLights })
      settingsWritten(context)
    }
    await session.draw(3)
    assert.ok(listed() > 0, 'on: the sun listed')
    write(false)
    await session.draw(2)
    assert.equal(listed(), 0, 'off: none listed')
    write(true)
    await session.draw(2)
    assert.ok(listed() > 0, 'on again: the sun listed')
  } finally {
    await session.close()
    served.restore()
  }
})
