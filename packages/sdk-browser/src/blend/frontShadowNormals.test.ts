// The nearest translucent layer's sun shadow is projected and denoised as the opaque surfaces' are
// (`projectsFrontSuns`): where the project traces the translucent surfaces' shadow and a sun casts,
// the front pass writes the layer's normals, which the projection's receiver and the denoise read,
// even where no transparent reflects and the reflections trace no front layer — its normals alone,
// 8 bytes a pixel, none of the trace's targets (#1679).
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
import { startFrontStages } from './frontPass.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { frontLayerRig } from '../lighting/reflections/frontDepth.fixture.ts'

/** The test that keeps or discards a front fragment, its line of the stage. */
const frontKeep = (code: string) => code.match(/ if\(!blendFragmentKept[^\n]*/)?.[0]

installGpuGlobals()

/** A session whose transparents reflect nothing, whose reflections trace the front layer where
 *  `frontLayer` says, the translucent surfaces' shadow traced (`quality`), a sun casting (`suns`),
 *  and the stages it starts — `shaded` the variant whose lit fragments that do not reflect write their
 *  normal too. */
function session(
  quality: number,
  suns: number,
  frontLayer = false,
  frontOutputs = 0,
  { locals = 0, localShadows = false } = {},
) {
  const started: string[] = []
  const rt = {
    gpu: { reflection: { front: { wanted: true }, settings: () => ({ frontLayer }) } },
    vis: {
      blendPipelines: {
        front: (outputs: number, _cut: boolean, shaded: boolean) => ({
          start: () => void started.push(`${outputs}${shaded ? ' shaded' : ''}`),
        }),
        water: undefined,
      },
    },
    blendState: {
      blendGpu: [{}],
      retiredItems: 0,
      frontLit: false,
      frontOutputs,
      waterItems: [],
    },
    setup: { translucentShadow: { quality, localShadows } },
    lights: {
      store: { unlit: false, shadowedSuns: suns, shadowedLocals: locals },
      pagedShadow: {},
      buffer: {},
    },
    views: { active: { overrides: { lighting: true } } },
    run: {},
    context: {},
  } as unknown as Parameters<typeof startFrontStages>[0]
  startFrontStages(rt)
  return started
}

test("the front pass writes the layer's normals where the translucent surfaces' sun shadow is traced", () => {
  // The stage of the normals, and the other variant compiled ahead where a sun casts: the depth alone, for the sun that stops.
  assert.deepEqual(session(1, 1), ['1 shaded', '0'], 'the stage of the normals')
  // No sun casts: the covering depth alone, and the shaded stage compiled ahead — the layer read for its shadow alone has no plain
  // set to fall back on while it compiles.
  assert.deepEqual(session(1, 0), ['0', '1 shaded'])
  // A transparent carries a lobe: its normals alone still, the projection reading no coat on the layer.
  assert.deepEqual(session(1, 1, false, 2), ['1 shaded', '0'])
  assert.deepEqual(session(0, 1), [], 'one sample of the map: no front pass for the shadow')
  // A reflecting layer's pass: the shaded variant where the sun's shadow is traced, the plain one ahead for the sun that stops.
  assert.deepEqual(session(1, 1, true), ['1 shaded', '1'])
  assert.deepEqual(session(0, 1, true), ['1'])
})

test("the front pass writes the layer's normals for the marks of the local lights its fragments read, without a sun", () => {
  const lamp = { locals: 1, localShadows: true }
  assert.deepEqual(session(1, 0, false, 0, lamp), ['1 shaded', '0'])
  // The project and its surfaces read no shadow of a local light: none is marked, the layer keeps its depth alone.
  assert.deepEqual(session(1, 0, false, 0, { locals: 1 }), ['0', '1 shaded'])
  assert.deepEqual(session(0, 0, false, 0, lamp), [])
})

test("the shaded front stage writes a lit fragment's normal under the diffuse flag where it does not reflect", () => {
  const shaded = blendFrontShader(2, undefined, [], undefined, false, true)
  const plain = blendFrontShader(2)
  // The same fragments kept; a lit one that does not reflect writes its normal, its lobes zero, under a flag no reflection reads.
  assert.match(shaded, /if\(!\(reflects\|\|blendLit\(in\.ids\.y\)\)\)\{return FrontOut\(/)
  assert.match(
    shaded,
    /let thinMark=select\(0u,1073741824u,any\(s\.subsurface!=vec3f\(0\.0\)\)\);\n if\(!reflects\)\{return FrontOut\(depth,4u\|thinMark,vec4f\(s\.N,s\.rough\),vec4u\(0u\)\);\}/,
  )
  // A thin fragment is marked thin where it reflects too, as its own trace reads it (`PAGED_SHADOW_FRONT_LAYER`).
  assert.match(shaded, /lobed\.on\)\|thinMark,vec4f\(s\.N,s\.rough\)/)
  assert.equal(frontKeep(shaded), frontKeep(plain), 'the same fragments kept')
  // The lit layer's shaded stage marks its thin fragments too, under its own flags, and widens nothing: the sampled lighting lights
  // the same fragments.
  const lit = blendFrontShader(3, undefined, [], undefined, false, true)
  assert.match(lit, /lobed\.on&&surfaceReflects\(model\)\)\|thinMark,/)
  assert.doesNotMatch(lit, /reflects\|\|blendLit/)
  assert.doesNotMatch(plain, /blendLit\(in\.ids\.y\)\)\)/, 'the plain stage writes as before')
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
