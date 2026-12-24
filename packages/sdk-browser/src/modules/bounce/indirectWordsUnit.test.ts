// The unit of the words the lighting reads of the pixels' indirect light, whatever gathered it (#1679): every source's light is
// written under the image's pre-exposure (`exposureChange`, from the pre-exposure the source holds its light under) and the lighting
// takes it out (`unPreExposed`), so the light it reads is the scene's, whether the view probes, the field, the reservoirs or the
// screen gathered it. The screen's and the reservoirs' were written a sixteenth of it (brought to the stored light's pre-exposure in place
// of the image's).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { packLight } from '../../gpu/core/smallFloatWgsl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { THIN_SCREEN_BACK_STATEMENT } from '../../lighting/deferred/indirectPassWgsl.ts'
import { screenIndirectWgsl } from '../../lighting/bounce/screen/indirectWgsl.ts'
import { exposureChange, preExposureOf } from '../../post/exposure/pre.ts'
import { screenIndirectSource } from '../../frame/render/preLight.ts'

type Vec3 = [number, number, number]

/** The light the lighting reads of a source whose light `light` (the scene's) is held under `held`, at the image's pre-exposure `now`. */
function readBack(light: Vec3, held: number, now: number) {
  const pack = shaderRun<{ packLight: (rgb: Vec3) => number }>(
    packLight,
    ['packLight'],
    {},
  ).packLight
  // The writer multiplies the source's light by the factor (`source.z`, `indirectWordsProgram`).
  const factor = exposureChange(now, held)
  const word = pack(light.map((c) => c * held * factor) as Vec3)
  const { screenIndirectAt } = shaderRun<{ screenIndirectAt: (coord: number[]) => number[] }>(
    screenIndirectWgsl(false),
    ['screenIndirectAt'],
    {
      view: { preExposure: [now, 1, 0, 0] },
      screenIndirect: {},
      textureDimensions: () => [4, 4],
      textureLoad: () => [word, 0, 0, 0],
    },
  )
  return screenIndirectAt([1, 1]).slice(0, 3)
}

const near = (seen: number[], want: number[]) =>
  seen.every((value, c) => Math.abs(value - want[c]!) <= 0.02 * want[c]!)

test('the lighting reads the scene’s light from a source of light that is not pre-exposed (the field) and from one held under the image’s pre-exposure (the reservoirs, the screen)', () => {
  for (const now of [0.25, 1e-3, 40]) {
    assert.ok(near(readBack([3, 2, 1], 1, now), [3, 2, 1]), `raw light at ${now}`)
    assert.ok(near(readBack([3, 2, 1], now, now), [3, 2, 1]), `pre-exposed light at ${now}`)
  }
})

test('the back of a thin surface takes the front’s irradiance out of the pre-exposure too, where its level gathers none at its back', () => {
  const back = (now: number) => {
    const { packLight: pack } = shaderRun<{ packLight: (rgb: Vec3) => number }>(
      packLight,
      ['packLight'],
      {},
    )
    const word = pack([3 * now, 2 * now, now])
    return shaderRun<{ back: (coord: number[], albedo: number[], foliage: boolean) => number[] }>(
      wgslProgram(
        `fn back(coord:vec2i,albedo:vec3f,foliage:bool)->vec4f{\n ${THIN_SCREEN_BACK_STATEMENT}\n return thinScreenBack;\n}`,
        [screenIndirectWgsl(false)],
      ),
      ['back'],
      {
        view: { preExposure: [now, 1, 0, 0] },
        screenIndirect: {},
        textureDimensions: () => [4, 4],
        textureLoad: () => [word, 0, 0, 1],
        thinSurface: () => true,
        thinScreenBack: [0, 0, 0, 0],
        screenOcclusionOnly: () => false,
        screenBackGathered: () => false,
        screenOcclusion: () => 1,
        screenOcclusionOf: () => 1,
      },
    ).back([1, 1], [1, 1, 1], false)
  }
  for (const now of [0.25, 1e-3, 40])
    assert.ok(near(back(now), [3, 2, 1, 2]), `at ${now}: ${back(now)}`)
})

test('the screen’s and the reservoirs’ words name the pre-exposure their light is held under, not the stored light’s', () => {
  const preLight = readFileSync(new URL('../../frame/render/preLight.ts', import.meta.url), 'utf8')
  const reservoirs = readFileSync(new URL('./resampledGather/frame.ts', import.meta.url), 'utf8')
  const field = readFileSync(new URL('./diffuseGrid/cache.ts', import.meta.url), 'utf8')
  // The reservoirs' light is traced times the image's pre-exposure (`rs.exposure.x`).
  assert.match(reservoirs, /words\.preExposure = r\.pre\n/)
  // The field's gather takes the probe cache's own pre-exposure out (`bounce.reach.w`): the scene's light.
  assert.match(field, /const FIELD_WORDS: IndirectSource = frameRecord\(\{[^}]*preExposure: 1,/)
  for (const text of [preLight, reservoirs]) assert.doesNotMatch(text, /storedLightExposureOf/)
  // The one writer brings each to the image's pre-exposure.
  const writer = readFileSync(
    new URL('../../lighting/bounce/screen/indirectWords.ts', import.meta.url),
    'utf8',
  )
  assert.match(
    writer,
    /paramFloats\[2\] = exposureChange\(preExposureOf\(rt\)\.now, source\.preExposure\)/,
  )
})

test('the screen’s words are written under the image’s pre-exposure, through the frame’s own record of them (`screenIndirectSource`)', () => {
  // A view that began no image: its pre-exposure is one, as `preExposureOf` answers it.
  const rt = { gpu: {} } as Parameters<typeof screenIndirectSource>[0]
  const view = {} as GPUTextureView
  const source = screenIndirectSource(rt, { diffuse: view, occlusion: view, ratio: 2 })
  assert.equal(source.preExposure, preExposureOf(rt).now)
  assert.equal(source.reduction, 2)
  assert.equal(source.light, view)
})
