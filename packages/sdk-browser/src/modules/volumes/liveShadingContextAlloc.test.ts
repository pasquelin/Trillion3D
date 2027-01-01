// An image of the density volumes begins allocating nothing once the view's records stand
// (`beginFrame`), at the defaults — the shadows, the translucency and the preshading off — and in
// both its phases: its context is the view's one record written again, the volumes drawn are listed
// and sorted in place and placed into the records the view holds, their levels of detail written
// into them, the camera's beer maps a pair it holds and the shadows' set-up its own record — where
// each phase made the context, the settings' reader, the volumes' list, its iterator, filter and
// sort, the records of every volume with their matrices and bounds, and each part of the context.
// The held resources are walked only at the image an option turned off (`releaseSwitchedOff`).
// Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { createSceneDensityVolumeStore } from '../../../../sdk-core/src/scene/densityVolume/store.ts'
import { defaultEngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { SparseVolumeEntry } from './file/sparseVolumeFile.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import { beginFrame } from './liveShadingContext.ts'
import { FOLLOWS_ONE } from './session.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

installGpuGlobals()

const identity = Array.from(IDENTITY_MATRIX4)

/** A session of the kit's device whose store holds two volumes of one sparse volume, one near the
 *  eye and one far before it; no light declared, the image unlit; every setting its default. */
function volumesSession() {
  const { device } = fakeDevice({ limits: { maxSampledTexturesPerShaderStage: 32 } })
  const g = material.graph('volume')
  const sampled = g.channel(g.sparseVolumeTextureSample(0), 'rgb')
  g.output('emissive', g.multiply(sampled, g.scalarParameter('density', 2)))
  const store = createSceneDensityVolumeStore()
  store.add({ id: 'far', source: 0, graph: g, matrix: [...identity.slice(0, 14), -50, 1] })
  store.add({ id: 'near', source: 0, graph: g, matrix: [...identity.slice(0, 14), -2, 1] })
  const entry = {
    node: 0,
    uri: 'smoke',
    resolution: [32, 32, 32],
    mipLevels: 1,
    frames: [{ offset: 0, bytes: 0, matrix: identity }],
  } as unknown as SparseVolumeEntry
  const sparse = {
    volumes: [entry],
    volumeOfNode: (node: number) => (node === 0 ? entry : undefined),
  } as unknown as SparseVolumes
  const target = device.createTexture({
    size: [64, 64],
    format: 'rgba16float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  })
  const gpu = {
    device,
    hdrTexture: target,
    hdrView: target.createView(),
    depthView: target.createView(),
    targetSize: [64, 64],
    deferred: { placeholders: { fog: {} } },
  }
  const main = { gpu, overrides: { lighting: true } }
  const rt = {
    gpu,
    views: { main, active: main, persistent: [] },
    context: {
      sceneDensityVolumes: store,
      sparseVolumesFile: Object.assign(async () => sparse, { forget() {}, ...FOLLOWS_ONE }),
    },
    lights: { store: { unlit: true }, buffer: {} },
    run: {
      frame: 1,
      diagnostic: '',
      gate: { resourcesChanged() {} },
      graphClocks: { time: 0, realTime: 0 },
    },
    diag: { diagnosticFailure() {} },
  } as unknown as WebgpuPagesRuntime
  return { device, rt }
}

test('an image of the volumes begins allocating nothing once its records stand, in both its phases', async () => {
  const { device, rt } = volumesSession()
  const encoder = device.createCommandEncoder()
  const cam = defaultEngineCamera()
  const begin = (phase: 'shadows' | 'image') => beginFrame(rt, device, encoder, cam, phase)
  assert.equal(begin('image'), undefined, 'none while the file is read')
  await turns(1)
  const c = begin('image')
  assert.ok(c, 'the file read')
  const [near, far] = c.placed
  assert.deepEqual(
    [c.placed.length, near.volume.id, far.volume.id],
    [2, 'near', 'far'],
    'both placed, the nearest first',
  )
  assert.equal(begin('shadows'), undefined, 'no shadow cast, no grid built: no shadows phase')
  let other = 0
  const bytes = grown(() => {
    begin('shadows')
    const again = begin('image')
    if (again !== c || again.placed[0] !== near || again.placed[1] !== far) other++
  })
  assert.equal(other, 0, 'the same context and records at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
