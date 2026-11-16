// A face of the sky meshes' capture draws the sky surfaces alone, unlit, and speaks for no one else: drawn again for
// anything but a sky that moved, it hands in the same sky, owing neither the capture nor the main view. A face that
// did owe them broke the main view at each hand-in, whose histories began again: the world never held.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSkyLight } from '../../../../sdk-core/src/modules/sky/skyLight.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/quality.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  removeWebgpuView,
  renderWebgpuView,
  resizeWebgpuView,
} from '../backend/state/persistentView.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { flushWebgpuPages } from './flush.ts'
import { renderSkyMeshes, skyMeshesOf } from '../../modules/sky/frame/encodeSkyMeshes.ts'
import { setSkyLightSource, skyLightStateOf } from './skyLightState.ts'

const VIEWS = { render: renderWebgpuView, resize: resizeWebgpuView, remove: removeWebgpuView }

/** The quad, a sky surface, drawn under a real-time sky light; `frames` draws that many images of its faces. */
async function skyQuad() {
  const fixture = quadScene()
  Object.assign(fixture.material, { sky: true, transparent: true })
  const { rt } = await drawnQuad({ ownLoop: true }, fixture, {
    ...BACKEND,
    limits: { ...BACKEND.limits, maxTextureDimension2D: 4096 },
  })
  setSkyLightSource(rt, {
    part: resolveSkyLight({}, DEFAULT_SKY_QUALITY),
    position: [0, 0, 0],
  } as never)
  const view = camera()
  const frames = async (count: number) => {
    for (let k = 0; k < count; k++) {
      renderSkyMeshes(rt, view, VIEWS)
      await flushWebgpuPages(rt, { image: false })
    }
  }
  return { rt, frames }
}

test('a sky that moved owes the capture; a face drawn again for anything else does not', async (t) => {
  const { rt, frames } = await skyQuad()
  await frames(12)
  assert.ok(skyMeshesOf(rt), 'the cube is whole')
  const owe = t.mock.method(skyLightStateOf(rt).capture!, 'owe')
  const handed = skyMeshesOf(rt)!.revision,
    held = rt.run.gate.revisions.view
  // Another node moved: the revision every view holds moved, the faces are drawn again, the same sky.
  rt.run.gate.sceneChanged(CAUSE.sceneLights)
  await frames(12)
  assert.ok(skyMeshesOf(rt)!.revision > handed, 'the faces handed in again')
  assert.equal(owe.mock.callCount(), 0, 'the same sky owes nothing')
  assert.equal(rt.run.gate.revisions.view, held, 'nor breaks the main view')
  rt.blendState.skyItems[0]!.surface.baseColor[0] = 0.25
  rt.run.gate.sceneChanged(CAUSE.sceneLights)
  await frames(12)
  assert.ok(owe.mock.callCount() > 0, 'its colour moved: owed')
})
