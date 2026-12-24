// The scene view's draw names the cache's resources one by one (#1342): the record a hit's resources come in is written in place each image
// (`hitImprints.ts`), so a group held for the record alone went on binding the tables the cache made again — destroyed once the image that
// replaced them was submitted — and the next submit lost the device ("Buffer 'Trillion3D surface atlas tables' used in submit while destroyed",
// switching from `surface-atlas-imprints` to `scene-visualization`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { sceneViewSession } from './sceneVisualize.fixture.ts'

// Mutant: the draw's identity names the hit's record (`reads.hit`) in place of its resources.
test('the scene view’s draw is bound again over the cache’s tables once the cache made them again', async () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const buffer = (label: string) =>
    device.createBuffer({ label, size: 256, usage: GPUBufferUsage.STORAGE })
  const view = (label: string) =>
    device.createTexture({ label, size: [4, 4], format: 'rgba16float', usage: 4 }).createView()
  // The cache's resources as `hitImprints.ts` hands them: one record, written in place each image.
  const hit = {
    tables: buffer('Trillion3D surface atlas tables'),
    depth: view('depth'),
    final: view('final'),
    direct: view('direct'),
    indirect: view('indirect'),
    frames: view('frames'),
    factors: buffer('factors'),
    feedback: buffer('feedback'),
    grid: buffer('grid'),
    instances: buffer('instances'),
  }
  const bound: GPUBindGroupDescriptor[] = []
  const { encode, untilDrawn, dispose } = sceneViewSession(
    {},
    { hit: { resources: () => hit } },
    (_, group) => void bound.push(group),
  )
  /** The buffers the last draw's groups bind. */
  const buffersBound = () =>
    bound.flatMap(({ entries }) =>
      [...entries].map(({ resource }) => (resource as { buffer?: GPUBuffer }).buffer),
    )
  try {
    await untilDrawn('drawn')
    assert.ok(buffersBound().includes(hit.tables), 'the tables bound')
    // The cache grows its tables: the old ones retired, destroyed once this image is submitted.
    const old = hit.tables
    hit.tables = buffer('Trillion3D surface atlas tables')
    bound.length = 0
    encode()
    assert.ok(buffersBound().includes(hit.tables), 'the new tables bound')
    assert.ok(!buffersBound().includes(old), 'the old ones no more')
  } finally {
    dispose()
  }
})
