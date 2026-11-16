// The paths trace no cloud of a sky not shown yet (`skyShown`): the image is of no sky until every
// part of it lands, its clouds then traced with the rest.
import test from 'node:test'
import assert from 'node:assert/strict'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { families } from '../../session/host/families.ts'
import { runtime, SCENE, word } from '../../frame/render/skyFollow.fixture.ts'
import { applySkyToRuntime, landSky, skyStateOf } from '../sky/kit.fixture.ts'
import { heldClouds, tracedCloudsOf } from './cloudFrame.ts'

test('a sky not shown gives the paths no cloud; landed, its clouds', async () => {
  // The sky's code, which holds the clouds the paths read (`skyCode`).
  families.sky.get()
  await families.sky.settled()
  const rt = runtime({})
  const device = { limits: { maxSampledTexturesPerShaderStage: 64 } } as unknown as GPUDevice
  noteFirstImage(device)
  Object.assign(rt.gpu, { device })
  applySkyToRuntime(rt, word({ clouds: true }), SCENE)
  // The part followed and its material's textures landed.
  Object.assign(skyStateOf(rt)!, { part: skyStateOf(rt)!.given!.clouds, material: { entries: [] } })
  const settings = { pathTracingEnableReferenceClouds: true } as never
  const traced = () => tracedCloudsOf(rt, device, settings, true, heldClouds())
  assert.equal(traced(), undefined, 'none while hidden')
  landSky(rt)
  assert.notEqual(traced(), undefined, 'traced once shown')
})
