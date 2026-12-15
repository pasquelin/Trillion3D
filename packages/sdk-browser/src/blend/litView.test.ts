// A blend layer under a view of the lit image (`BlendView.lightView`) shows the term the view shows of an opaque surface, by the same
// rules (`../lighting/direct/litViewWgsl.ts`): its fragment's view (`blendViewLight`) run as its shipped text runs, what it reads of its
// lights, bounce and reflection stood in for and watched. The lit image (code zero) is lit as before, past one test of the view's word.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { LIT_VIEW } from '../lighting/direct/litViewWgsl.ts'
import { close } from './blendModel.fixture.ts'
import {
  CATCHER,
  DIFFUSE_GREY,
  FORWARD,
  GREY,
  NONE,
  VIEW_KEY,
  VOLUME_LIT,
  exposed,
  fragment,
  sum,
  surface,
  watcher,
} from './litView.fixture.ts'
import { blendShader } from './shader.ts'

const BLEND = blendShader(VIEW_KEY)

/** The blend layer's term under the view `code` (`blendViewLight`), a layer of flags `flags`. */
function blendView(code: number, flags = FORWARD) {
  const { calls, watched, count } = watcher()
  const run = shaderRun<{ blendViewLight: (...args: unknown[]) => number[] }>(
    BLEND,
    ['blendViewLight'],
    {
      uni: { lightView: code },
      discard: undefined,
      surfaceModel: 0,
      blendLightsSet: watched('blendLightsSet', () => undefined),
      blendLightsOf: watched('blendLightsOf', () => [0.1, 0.2, 0.3]),
      declaredLighting: watched('declaredLighting', () => [2, 4, 0]),
      forwardIndirect: watched('forwardIndirect', (...a: unknown[]) => [
        [0.01, 0.02, 0.03],
        a[9] ? [0.2, 0.4, 0.6] : NONE,
      ]),
      environmentLighting: watched('environmentLighting', () => [0.04, 0.05, 0.06]),
      litSurface: watched('litSurface', (...a: number[][]) => sum(...a.slice(0, 5))),
      preExposedClipped: watched('preExposedClipped', (c: number[]) => exposed(c)),
    },
  )
  const shown = run.blendViewLight(fragment(flags), true, {}, surface(), [0, 0, 1], flags)
  return { shown, calls, count }
}

test('the blend fragment tests the view’s word once, before its lit path, and shows the view’s term in place of its light', () => {
  const body = /fn blendFragment\(in:VSOut[\s\S]*?\n}\n/.exec(BLEND)![0]
  assert.equal(body.split('uni.lightView').length - 1, 1, 'one read of the view')
  assert.match(
    body,
    /if\(uni\.lightView!=0u&&BLEND_LIGHTING!=L_UNLIT&&blendLit\(flags\)\)\{return blendShownOut\(in,s,blendViewLight\(in,front,g,s,V,flags\),unlit,masked\);\}\n let clamped=s\.rough;\n if\(!unlit\)\{/,
  )
  // The beauty's lit sum is the one it was, through the one tail.
  assert.match(
    body,
    /rgb=litSurface\(lights,indirect\[0\],environmentLighting\(rgb,m,s\.N,s\.ao\),indirect\[1\],s\.emissive,s\.N,in\.view,s\.ao\);/,
  )
  assert.match(
    body,
    /return blendShownOut\(in,s,vec4f\(preExposedClipped\(rgb\),alpha\),unlit,masked\);/,
  )
  assert.match(
    BLEND,
    /struct BlendView\{[^}]*reduced:vec2f,lightView:u32,frontLit:u32,frontShadow:u32,\}/,
  )
})

test('under the lighting view the layer is lit as a grey of no metal, no specular and no emission, as an opaque surface is', () => {
  const { shown, calls, count } = blendView(LIT_VIEW.lighting)
  assert.equal(count('blendLightsOf'), 1)
  const lit = calls.blendLightsOf[0][3] as ReturnType<typeof surface>
  assert.deepEqual([lit.rgb, lit.metal, lit.emissive], [GREY, 0, NONE])
  // The reflection is weighed on no reflectance (`indirectF0` of the grey, its specular none): the façade's colour is not reflected.
  const [rgb, metal, f0, , , , , , , reflects] = calls.forwardIndirect[0]
  assert.deepEqual([rgb, metal, f0, reflects], [GREY, 0, NONE, true])
  assert.deepEqual(calls.environmentLighting[0].slice(0, 2), [GREY, 0])
  const [lights, , , , emissive] = calls.litSurface[0]
  assert.deepEqual([lights, emissive], [[0.1, 0.2, 0.3], NONE])
  const whole = sum([0.1, 0.2, 0.3], [0.01, 0.02, 0.03], [0.04, 0.05, 0.06], [0.2, 0.4, 0.6])
  close(shown, [...exposed(whole), 0.4], 'lighting')
  assert.equal(count('declaredLighting'), 0)
})

test('under the reflections’ view the layer shows its reflection alone, weighed on its own reflectance', () => {
  const { shown, calls, count } = blendView(LIT_VIEW.reflections)
  assert.deepEqual(shown, [0.4, 0.8, 1.2, 0.4])
  assert.equal(count('blendLightsSet'), 1)
  const [rgb, metal, f0, , , , , , , reflects] = calls.forwardIndirect[0]
  assert.deepEqual([rgb, metal, f0, reflects], [[0.6, 0.2, 0.1], 0, [0.04, 0.04, 0.04], true])
  for (const name of ['blendLightsOf', 'declaredLighting', 'litSurface', 'environmentLighting'])
    assert.equal(count(name), 0, name)
})

test('under the shadows’ view the layer shows the share its shadows let through, raw, white where it walks no light', () => {
  for (const flags of [FORWARD, CATCHER]) {
    const { shown, count } = blendView(LIT_VIEW.shadows, flags)
    assert.deepEqual(shown, [0.5, 0.5, 0.5, 0.4], `flags ${flags}`)
    assert.equal(count('blendLightsSet'), 1)
    assert.equal(count('declaredLighting'), 1)
    for (const name of ['preExposedClipped', 'forwardIndirect', 'blendLightsOf'])
      assert.equal(count(name), 0, name)
  }
  const volume = blendView(LIT_VIEW.shadows, VOLUME_LIT)
  assert.deepEqual(volume.shown, [1, 1, 1, 0.4])
  assert.equal(volume.count('declaredLighting'), 0)
  // The walk sums its lights as a catcher sums them, whatever the layer's model.
  assert.match(BLEND, /surfaceModel=6u;\n {3}shown=litViewVisibility\(declaredLighting\(/)
})

test('under the indirect diffuse view the layer shows its bounce and environment alone, on the view’s grey', () => {
  const { calls, count } = blendView(LIT_VIEW.indirectDiffuse)
  assert.equal(count('blendLightsOf'), 0)
  assert.equal(count('blendLightsSet'), 1)
  const [rgb, metal, , , , , , , , reflects] = calls.forwardIndirect[0]
  assert.deepEqual([rgb, metal, reflects], [DIFFUSE_GREY, 0, false])
  assert.deepEqual(calls.environmentLighting[0].slice(0, 2), [DIFFUSE_GREY, 0])
  const [lights, , , reflection, emissive] = calls.litSurface[0]
  assert.deepEqual([lights, reflection, emissive], [NONE, NONE, NONE])
})

test('the probes’ irradiance, and a shadow catcher outside the shadows’ view, read no light and draw nothing', () => {
  for (const [code, flags] of [
    [LIT_VIEW.bounce, FORWARD],
    [LIT_VIEW.lighting, CATCHER],
    [LIT_VIEW.reflections, CATCHER],
    [LIT_VIEW.indirectDiffuse, CATCHER],
  ]) {
    const { calls } = blendView(code, flags)
    assert.deepEqual(Object.keys(calls), [], `view ${code}, flags ${flags}`)
  }
  assert.match(BLEND, /if\(!shows\|\|modelFlag\(flags\)==6u\)\{discard;return vec4f\(0\.0\);\}/)
})
