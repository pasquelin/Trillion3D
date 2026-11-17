// The light an imprint's texel sends back (`imprintLight`, `combineWgsl.ts`) holds the environment's light at its normal by the law the deferred
// lighting gives the same surface (`environmentIrradiance`, `../../direct/environmentIrradianceWgsl.ts`), and none where the world declares
// no environment: the shipped programs run as JavaScript (`shaderRun`), the environment packed by the engine's own law (`packEnvironment`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { combineWgsl } from './combineWgsl.ts'
import { lightsProgramOf } from '../copyWgsl.ts'
import { ENVIRONMENT_LIGHTING_WGSL } from '../../direct/lightingWgsl.ts'
import { ENVIRONMENT_IRRADIANCE_WGSL } from '../../direct/environmentIrradianceWgsl.ts'
import { reflectionRayLightWgsl } from '../../reflections/rayLightWgsl.ts'
import {
  addHemisphereIrradiance,
  addUniformIrradiance,
  emptyIrradiance,
  ENVIRONMENT_COEFFICIENTS,
  packEnvironment,
  SCENE_ENVIRONMENT_FLOATS,
} from '../../../../../sdk-core/src/scene/core/environment.ts'

type V3 = number[]
type ImprintLight = {
  imprintLight: (albedo: V3, received: V3, emission: V3, N: V3, preExposure: number) => V3
}
type Irradiance = { environmentIrradiance: (N: V3) => V3 }
type Deferred = {
  environmentLightingWith: (rgb: V3, metal: number, N: V3, ao: number, sky: V3) => V3
}

/** The light buffer's environment as the GPU reads it (`directLights.environment`): the nine coefficients of `sh`, one `vec4` each, as
 *  the engine packs them (`packEnvironment`), in single floats. */
const environmentOf = (sh: number[]) => {
  const packed = packEnvironment({ irradiance: sh }, new Float32Array(SCENE_ENVIRONMENT_FLOATS))
  const coefficient = (k: number) => [...packed.subarray(k * 4, k * 4 + 4)]
  return Array.from({ length: ENVIRONMENT_COEFFICIENTS }, (_, k) => coefficient(k))
}

/** A sky over a ground, coloured so that a channel read for another tells: the sky's irradiance on a normal up, the ground's on one
 *  down, their mean across. */
const SKY = [1, 0.8, 0.6],
  GROUND = [0.2, 0.15, 0.1],
  UP = [0, 1, 0],
  DOWN = [0, -1, 0],
  SIDE = [1, 0, 0],
  TILTED = [0.3, 0.8, -0.52].map((c) => c / Math.hypot(0.3, 0.8, -0.52))
const HEMISPHERE = environmentOf(addHemisphereIrradiance(emptyIrradiance(), SKY, GROUND, UP))
/** An ambient: the same irradiance at every normal. */
const AMBIENT_RGB = [0.5, 0.25, 0.125]
const AMBIENT = environmentOf(addUniformIrradiance(emptyIrradiance(), AMBIENT_RGB))
/** A world that declares no environment: every coefficient zero. */
const NONE = environmentOf(emptyIrradiance())
/** A texel's albedo, the light its lights and the radiosity give it, its emission, the pre-exposure the light is kept at. */
const ZERO = [0, 0, 0],
  ALBEDO = [0.26, 0.4, 0.6],
  RECEIVED = [0.9, 0.7, 0.5],
  EMISSION = [0.01, 0.02, 0.03],
  PRE = 0.37

const COMBINE = combineWgsl(false, WORD_LIGHT_FORMAT)
const DEFERRED = wgslModule(ENVIRONMENT_LIGHTING_WGSL)

/** `imprintLight` of the shipped `program`, the light buffer holding `environment`. */
const imprintLightOf = (program: string, environment: number[][]) => {
  const scope = { directLights: { environment } }
  return shaderRun<ImprintLight>(program, ['imprintLight'], scope).imprintLight
}

/** `environmentIrradiance` of the shipped `program`, the light buffer holding `environment`. */
const irradianceOf = (program: string, environment: number[][]) => {
  const scope = { directLights: { environment } }
  return shaderRun<Irradiance>(program, ['environmentIrradiance'], scope).environmentIrradiance
}

const near = (got: V3, want: V3, what: string) => {
  for (let k = 0; k < 3; k++) {
    const tolerance = 1e-6 * Math.max(1, Math.abs(want[k]!))
    assert.ok(Math.abs(got[k]! - want[k]!) <= tolerance, `${what}: ${got} against ${want}`)
  }
}

test('the environment’s irradiance the deferred lighting reads is the sky over a ground’s: the sky’s up, the ground’s down, their mean across, the ambient’s everywhere (kills: a channel read for another)', () => {
  const deferred = irradianceOf(DEFERRED, HEMISPHERE)
  near(deferred(UP), SKY, 'up')
  near(deferred(DOWN), GROUND, 'down')
  near(
    deferred(SIDE),
    SKY.map((c, k) => (c + GROUND[k]!) / 2),
    'across',
  )
  const ambient = irradianceOf(DEFERRED, AMBIENT)
  for (const N of [UP, DOWN, SIDE, TILTED]) near(ambient(N), AMBIENT_RGB, 'the ambient')
  assert.deepEqual(irradianceOf(DEFERRED, NONE)(TILTED), ZERO)
})

test('an imprint holds the diffuse light the deferred lighting gives its surface from the environment: its albedo over π times the irradiance at its normal, at the pre-exposure (kills: the environment left out of the imprint, taken without the pre-exposure)', () => {
  const imprint = imprintLightOf(COMBINE, HEMISPHERE)
  const scope = {
    directLights: { environment: HEMISPHERE },
    // A plain surface: its diffuse colour is its colour less its metal (`modelDiffuse`), no cloth's fuzz.
    clothDiffuse: (rgb: V3, metal: number) => [...rgb, metal],
  }
  const run = shaderRun<Deferred>(DEFERRED, ['environmentLightingWith'], scope)
  for (const N of [UP, DOWN, SIDE, TILTED]) {
    // The deferred lighting's diffuse light of a plain surface of that albedo, no occlusion, no sky light beside.
    const deferred = run.environmentLightingWith(ALBEDO, 0, N, 1, ZERO)
    near(imprint(ALBEDO, ZERO, ZERO, N, 1), deferred, `the imprint at ${N}`)
    near(
      imprint(ALBEDO, ZERO, ZERO, N, PRE),
      deferred.map((c) => c * PRE),
      `pre-exposed at ${N}`,
    )
  }
  // Under the sky alone, up: the albedo times the sky's irradiance over π.
  near(
    imprint(ALBEDO, ZERO, ZERO, UP, 1),
    ALBEDO.map((a, k) => (a * SKY[k]!) / Math.PI),
    'up',
  )
})

test('an imprint lit by its lights and an ambient sends back its albedo over π times both, plus its emission', () => {
  const imprint = imprintLightOf(COMBINE, AMBIENT)
  const lit = ALBEDO.map((a, k) => (RECEIVED[k]! + AMBIENT_RGB[k]! * PRE) * a)
  const want = lit.map((c, k) => c / Math.PI + EMISSION[k]!)
  near(imprint(ALBEDO, RECEIVED, EMISSION, TILTED, PRE), want, 'lights, ambient, emission')
})

test('a world with no environment gives an imprint the light it gave before, bit for bit: its albedo over π times what it receives, plus its emission (kills: anything added where no environment is declared)', () => {
  const imprint = imprintLightOf(COMBINE, NONE)
  const inversePi = wgslConstants(COMBINE).INVERSE_PI!
  const before = ALBEDO.map((a, k) => RECEIVED[k]! * a * inversePi + EMISSION[k]!)
  for (const N of [UP, DOWN, SIDE, TILTED])
    assert.deepEqual(imprint(ALBEDO, RECEIVED, EMISSION, N, PRE), before)
  assert.deepEqual(imprint(ALBEDO, ZERO, ZERO, TILTED, PRE), ZERO, 'nothing lights it: black')
})

test('the capture starts a page with the combine’s light: the same law, at the captured normal of the page’s imprint and the pre-exposure, in every format (kills: the capture’s final light without the environment)', () => {
  const combined = imprintLightOf(COMBINE, HEMISPHERE)
  const normal = /let N=scDecodeNormal\(scImprint\(w\.info\.z\),textureLoad\(capNormal,p,0\)\.xy\);/
  const word =
    /lit=packLight\(imprintLight\(albedo,unpackLight\(direct\)\+unpackLight\(indirect\),emission,N,params\.preExposure\)\);/
  const floats = /lit=imprintLight\(albedo,direct\+indirect,emission,N,params\.preExposure\);/
  for (const format of [WORD_LIGHT_FORMAT, 'rgba16float'] as const) {
    const lights = lightsProgramOf(format)
    assert.match(lights, normal)
    assert.match(lights, format === WORD_LIGHT_FORMAT ? word : floats)
    assert.doesNotMatch(lights, /lit=(?:packLight\()?finiteLight\(/, `${format}: its own law`)
    const captured = imprintLightOf(lights, HEMISPHERE)
    for (const N of [UP, TILTED]) {
      const want = combined(ALBEDO, RECEIVED, EMISSION, N, PRE)
      assert.deepEqual(captured(ALBEDO, RECEIVED, EMISSION, N, PRE), want)
    }
  }
  // The combine reads the texel's normal on its page's imprint, the light at the lighting's pre-exposure.
  assert.match(
    COMBINE,
    /let N=scDecodeNormal\(scImprint\(scPageW\(page,0u\)\),textureLoad\(normalAtlas,texel,0\)\.xy\);\n let light=imprintLight\(albedo,direct\+indirect,emission,N,lp\.preExposure\);/,
  )
})

test('every program that reads the environment’s irradiance holds the one law of it: the deferred lighting, the combine, the capture and the reflections’ hits no imprint lights', () => {
  const programs = {
    'the deferred lighting': DEFERRED,
    'the combine': COMBINE,
    'the combine of a compressed atlas in half floats': combineWgsl(true, 'rgba16float'),
    'the capture’s lights': lightsProgramOf(WORD_LIGHT_FORMAT),
    'the reflections’ ray light': wgslModule(reflectionRayLightWgsl(1)),
  }
  for (const [name, text] of Object.entries(programs)) {
    assert.equal(text.match(/fn environmentIrradiance\(/g)?.length, 1, name)
    assert.ok(text.includes(ENVIRONMENT_IRRADIANCE_WGSL.text), name)
  }
})
