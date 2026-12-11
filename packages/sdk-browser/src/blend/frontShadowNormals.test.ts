// The nearest translucent layer's sun shadow is projected and denoised as the opaque surfaces' are
// (`projectsFrontSuns`): where the project traces the translucent surfaces' shadow and a sun casts,
// the front pass writes the layer's normals, which the projection's receiver and the denoise read,
// even where no transparent reflects and the reflections trace no front layer — its normals alone,
// 8 bytes a pixel, none of the trace's targets (#1679).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { startFrontStages } from './frontPass.ts'
import { frontLayerRig } from '../lighting/reflections/frontDepth.fixture.ts'

installGpuGlobals()

/** A session whose transparents reflect nothing and whose reflections trace no front layer, the
 *  translucent surfaces' shadow traced (`quality`), a sun casting (`suns`), and the stages it starts. */
function session(quality: number, suns: number) {
  const started: number[] = []
  const rt = {
    gpu: { reflection: { front: { wanted: true }, settings: () => ({ frontLayer: false }) } },
    vis: {
      blendPipelines: {
        front: (outputs: number) => ({ start: () => void started.push(outputs) }),
        water: undefined,
      },
    },
    blendState: {
      blendGpu: [{}],
      retiredItems: 0,
      frontLit: false,
      frontOutputs: 0,
      waterItems: [],
    },
    setup: { translucentShadow: { quality } },
    lights: { store: { unlit: false, shadowedSuns: suns }, pagedShadow: {}, buffer: {} },
    views: { active: { overrides: { lighting: true } } },
    run: {},
    context: {},
  } as unknown as Parameters<typeof startFrontStages>[0]
  startFrontStages(rt)
  return started
}

test("the front pass writes the layer's normals where the translucent surfaces' sun shadow is traced", () => {
  assert.deepEqual(session(1, 1), [1], 'the stage of the normals')
  assert.deepEqual(session(1, 0), [0], 'no sun casts: the covering depth alone')
  assert.deepEqual(session(0, 1), [], 'one sample of the map: no front pass for the shadow')
})

test("a pass whose normals alone are read makes the layer's normals, never the trace's targets", () => {
  const { layer, bytes, front } = frontLayerRig()
  layer.begin(1, front, 1, bytes, false, true)
  const sizeOf = (view: GPUTextureView) => {
    const { width, height } = (view as unknown as { texture: GPUTexture }).texture
    return [width, height]
  }
  assert.deepEqual(sizeOf(layer.views.normals), [8, 4], 'the normals at the view’s size')
  assert.deepEqual(sizeOf(layer.views.traced), [1, 1], 'the traced radiance a texel')
  assert.deepEqual(layer.grids.pixels, [1, 1], 'the grids a texel')
  assert.equal(layer.views.resolved, undefined, 'no resolved pixels')
  // The normals' 8 bytes a pixel past the texel they held.
  assert.equal(bytes.targetBytes, (8 * 4 - 1) * 8)
})
