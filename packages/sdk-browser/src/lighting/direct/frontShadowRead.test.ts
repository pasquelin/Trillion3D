// A fragment of the nearest translucent layer reads its sun's shadow as an opaque pixel does (`frontShadowWgsl.ts`, #1679): the
// layer's denoised shares packed into the last band of the front's traced radiance (`frontShadowPack.ts`, `growFrontBands`), read
// in one load where the fragment's depth is the front pass's — the reflections' one test —, any other fragment tracing its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { functionBody } from '../../materials/texture/shaderRule.fixture.ts'
import { pagedShadowFragmentTraceWgsl } from './shadowTraceWgsl.ts'
import { PAGED_SHADOW_TRACE_KINDS_BOTH } from '../shadows/pagedShadow/trace/traceWgsl.ts'
import { BLEND_TRACE_BINDINGS } from '../../gpu/bind/bindLayout.ts'
import { frontLayerRig } from '../reflections/frontDepth.fixture.ts'

installGpuGlobals()

const traced = (front?: number) =>
  wgslSource(
    pagedShadowFragmentTraceWgsl(
      0,
      { ...BLEND_TRACE_BINDINGS, front },
      PAGED_SHADOW_TRACE_KINDS_BOTH,
    ),
  )

test("a blended fragment reads its sun's share in the front layer's band before it traces, in one load", () => {
  const code = traced(BLEND_TRACE_BINDINGS.front)
  const factor = functionBody(code, 'pagedShadowTraceFactor')
  assert.match(
    factor,
    /^\s*let shifted=[^\n]*;\n let front=pagedShadowFrontShare\(channel,shifted,N\);\n if\(front>=0\.0\)\{return front;\}/,
  )
  const share = functionBody(code, 'pagedShadowFrontShare')
  // Only where this image packed the band, for its suns, at the front pass's depth: the reflections' one test.
  assert.match(share, /uni\.frontShadow==0u\|\|channel>=3u\|\|!pagedShadowLightIsDirectional/)
  assert.match(
    share,
    /let at=vec2i\(pagedShadowTracePixel\)\+vec2i\(0,i32\(uni\.frontShadow-1u\)\);/,
  )
  assert.match(share, /if\(!frontDepthIs\(t\.z,pagedShadowTraceDepth\)\)\{return -1\.0;\}/)
  assert.equal(share.match(/textureLoad\(frontTraced/g)?.length, 1, 'one load of the band')
  // A program of no band traces every fragment, as before.
  assert.doesNotMatch(traced(), /pagedShadowFrontShare/)
})

test("the traced radiance holds the band of the suns' shadow last, a view tall: one rule of the bands' places", () => {
  const { layer, bytes, front } = frontLayerRig()
  const height = (view: GPUTextureView) =>
    (view as unknown as { texture: GPUTexture }).texture.height
  /** The traced radiance's height and the bands' rows after a pass of `outputs`, `normalsOnly` and `shaded`; the shadow's band
   *  the last, as the pack finds it (`traced.height - height`, the layer 4 tall). */
  const bands = (outputs: 0 | 1 | 3, normalsOnly: boolean, shaded: boolean) => {
    layer.begin(1, front, outputs, bytes, false, normalsOnly, shaded)
    const traced = height(layer.views.traced)
    if (shaded) assert.equal(layer.shadowRow, traced - 4, 'the shadow band last')
    return [traced, layer.shadowRow, layer.litRow]
  }
  // The shadow alone reads the layer: its normals, and the band the only one.
  assert.deepEqual(bands(1, true, true), [4, 0, -1])
  // The reflections' band, then the shadow's.
  assert.deepEqual(bands(1, false, true), [8, 4, -1])
  // The sampled lighting's band between them.
  assert.deepEqual(bands(3, false, true), [12, 8, 4])
  // No shadow: no band, the lit layer's two as before.
  assert.deepEqual(bands(3, false, false), [8, -1, 4])
  assert.deepEqual(bands(1, false, false), [4, -1, -1])
})
