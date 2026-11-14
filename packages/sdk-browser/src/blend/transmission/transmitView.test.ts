// A transmissive layer under a view of the lit image (`BlendView.lightView`) shows the term the view shows of an opaque surface, by the
// same rules (`../../lighting/direct/litViewWgsl.ts`): its record (`thinLayerOf`) and what it adds (`thinViewAdd`), run as their shipped
// text runs, what they read of the lights, bounce, reflection and fog stood in for and watched.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { LIT_VIEW } from '../../lighting/direct/litViewWgsl.ts'
import { close } from '../blendModel.fixture.ts'
import {
  DIFFUSE_GREY,
  GREY,
  NONE,
  VIEW_KEY,
  exposed,
  fragment,
  sum,
  surface,
  watcher,
} from '../litView.fixture.ts'
import { blendShader } from '../shader.ts'
import { transmitWgsl } from './transmitWgsl.ts'

const TRANSMIT = blendShader(VIEW_KEY, { stage: transmitWgsl(VIEW_KEY, false) })

/** A layer's record (`Thin`), by its members. */
type Layer = Record<string, number[] | number>

/** The transmissive layer's record (`thinLayerOf`) under the view `code`, of a clear dielectric with the colour `surface()` tints it with. */
function thinLayer(code: number) {
  const { watched, count } = watcher()
  const run = shaderRun<{ thinLayerOf: (...args: unknown[]) => Layer }>(
    TRANSMIT,
    ['thinLayerOf'],
    {
      uni: { lightView: code },
      blendToEye: () => [0, 0, 1],
      blendFog: watched('blendFog', () => [0.1, 0.1, 0.1, 0.5]),
    },
  )
  const material = { transmission: 1, model: 0, thickness: 0, attenuation: NONE, invIor: 1 / 1.5 }
  const kept = { kept: true, s: surface(), g: {}, mapAlpha: 1 }
  const layer = run.thinLayerOf(fragment(), kept, material, 3.4e38)
  return { layer, fogs: count('blendFog') }
}

test('a transmissive layer under a view takes no fog, and under the lighting view no specular: no Fresnel off what it lets through, its tint its own', () => {
  const tint = [0.6, 0.2, 0.1]
  // Seen face on, a third of it covered (its roughness): the Fresnel is its reflectance.
  const beauty = thinLayer(0)
  assert.equal(beauty.fogs, 1)
  close(beauty.layer.specularColor as number[], [0.04, 0.04, 0.04], 'specular')
  close(
    beauty.layer.transmittance as number[],
    tint.map((c) => 0.96 * 0.96 * c * 0.7),
    'transmittance',
  )
  for (const code of [1, 2, 3, 4, 5]) {
    const { layer, fogs } = thinLayer(code)
    assert.equal(fogs, 0, `view ${code}`)
    assert.deepEqual(layer.fog, [0, 0, 0, 1])
    assert.equal(layer.coverage, code === LIT_VIEW.bounce ? 0 : 1)
    const lit = code === LIT_VIEW.lighting
    close(layer.specularColor as number[], lit ? NONE : [0.04, 0.04, 0.04], `specular ${code}`)
    close(
      layer.transmittance as number[],
      tint.map((c) => (lit ? 1 : 0.96 * 0.96) * c * 0.7),
      `transmittance ${code}`,
    )
  }
})

/** A layer's record: half covered, letting half through, unfogged. */
const THIN = {
  N: [0, 0, 1],
  V: [0, 0, 1],
  rough: 0.3,
  metal: 0.8,
  top: 0.5,
  specularColor: [0.04, 0.04, 0.04],
  transmittance: [0.5, 0.5, 0.5],
  fog: [0, 0, 0, 1],
  coverage: 1,
  unlit: false,
}

/** What a transmissive layer adds under the view `code` (`thinViewAdd`), its record `layer`. */
function thinView(code: number, layer = THIN) {
  const { calls, watched, count } = watcher()
  const run = shaderRun<{ thinViewAdd: (...args: unknown[]) => number[] }>(
    TRANSMIT,
    ['thinViewAdd'],
    {
      uni: { lightView: code, roughDiffuse: 0, shadingAccurate: 0 },
      surfaceModel: 0,
      thinAdd: watched('thinAdd', () => [1, 2, 3]),
      declaredLightingSplit: watched('declaredLightingSplit', () => ({
        diffuse: [9, 9, 9],
        specular: [1, 4, 0],
      })),
      surfaceReflection: watched('surfaceReflection', () => [0.2, 0.4, 0.6]),
      translucentGiIrradiance: watched('translucentGiIrradiance', () => [0.3, 0.3, 0.3]),
      lambertDiffuse: watched('lambertDiffuse', () => [0.01, 0.01, 0.01]),
      environmentLighting: watched('environmentLighting', () => [0.02, 0.02, 0.02]),
      litSurface: watched('litSurface', (...a: number[][]) => sum(...a.slice(0, 5))),
      preExposedClipped: watched('preExposedClipped', (c: number[]) => exposed(c)),
    },
  )
  return { add: run.thinViewAdd(fragment(), surface(0.8), layer), calls, count }
}
test('what a transmissive layer adds under each view: its whole light on the grey, its reflection, its shadows’ share raw, its indirect diffuse light', () => {
  const lighting = thinView(LIT_VIEW.lighting)
  assert.deepEqual(lighting.add, [2, 4, 6])
  const [, lit, record] = lighting.calls.thinAdd[0] as [
    unknown,
    ReturnType<typeof surface>,
    typeof THIN,
  ]
  assert.deepEqual([lit.rgb, lit.metal, lit.emissive, record.metal], [GREY, 0, NONE, 0])
  const reflections = thinView(LIT_VIEW.reflections)
  close(reflections.add, [0.4, 0.8, 1.2], 'reflections')
  assert.deepEqual(reflections.calls.surfaceReflection[0][0], [0.04, 0.04, 0.04])
  // Its shadows' share, where it keeps the scene back (one less its multiply, a half): a lit pixel stays white through it.
  const shadows = thinView(LIT_VIEW.shadows)
  assert.deepEqual(shadows.add, [0.125, 0.125, 0.125])
  assert.deepEqual(shadows.calls.declaredLightingSplit[0].slice(0, 2), [[0.6, 0.2, 0.1], 0.8])
  assert.equal(shadows.count('preExposedClipped'), 0)
  const diffuse = thinView(LIT_VIEW.indirectDiffuse)
  assert.deepEqual(diffuse.calls.lambertDiffuse[0].slice(0, 2), [DIFFUSE_GREY, 0])
  assert.deepEqual(diffuse.calls.environmentLighting[0].slice(0, 2), [DIFFUSE_GREY, 0])
  const [lights, , , reflection, emissive] = diffuse.calls.litSurface[0]
  assert.deepEqual([lights, reflection, emissive], [NONE, NONE, NONE])
  close(diffuse.add, exposed([0.015, 0.015, 0.015]), 'indirect diffuse')
  for (const view of [reflections, shadows, diffuse]) assert.equal(view.count('thinAdd'), 0)
  // The probes' irradiance: the layer covers nothing (`thinLayerOf`), and adds nothing.
  const bounce = thinView(LIT_VIEW.bounce, { ...THIN, coverage: 0 })
  assert.deepEqual(bounce.add, NONE)
  assert.deepEqual(Object.keys(bounce.calls), ['preExposedClipped'])
  assert.match(
    TRANSMIT,
    /if\(uni\.lightView!=0u&&!l\.unlit\)\{add=thinViewAdd\(in,s,l\);\}\n else\{add=preExposedClipped\(thinAdd\(in,s,l\)\);\}/,
  )
})
