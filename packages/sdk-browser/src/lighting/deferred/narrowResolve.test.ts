// The narrow resolve (#849): a scene of at most `TILE_LIGHTS` lights is lit by a program whose light
// array is that long, and never a wider scene by it; its cells' lists are in the pool as a wide
// scene's (#1369), walked by the same loop. A scene with no shadow slot by the program with no
// shadow code (#1249). The ambient occlusion the image drew is read by the opaque resolve alone, and applied
// to the emission, the sky light and the probes' light as the view says.
import test from 'node:test'
import assert from 'node:assert/strict'
import { LIGHT_SETTINGS } from '../../../../sdk-core/src/scene/light/contracts.ts'
import { createDeferredLighting } from './deferred.ts'
import { recorder } from './recorder.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { contractLightingShader, litPassShaders } from '../../gpu/core/shaderTexts.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import {
  AMBIENT_OCCLUSION_READ_WGSL,
  AMBIENT_SPECULAR_OCCLUSION_WGSL,
} from './ambientOcclusionWgsl.ts'
import { DEFERRED_BINDINGS } from './bindings.ts'
import { indirectLayoutEntries, unlitLayoutEntries } from './layoutEntries.ts'

test("the narrow resolve bounds its light array, the rest of its program the wide one's", () => {
  for (const bounce of [false, true]) {
    const narrow = litPassShaders(bounce, { narrow: true, lobeless: true }),
      wide = litPassShaders(bounce)
    // The passes that walk the lights: the sun's and the local lights'.
    for (const pass of ['sun', 'local'] as const) {
      assert.match(
        narrow[pass],
        new RegExp(`items:array<DirectLight,${LIGHT_SETTINGS.tileLights}>`),
      )
      assert.match(wide[pass], /items:array<DirectLight>/)
      // That both give the same sum, bit for bit, runs on the GPU:
      // `tests/gpu/lighting/narrow-resolve.gpu.ts`.
      const outside = (code: string) => code.replace(/items:array<DirectLight(,\d+)?>/g, '')
      assert.equal(outside(narrow[pass]), outside(wide[pass]))
    }
  }
})

test('a narrow scene is lit by the narrow program, a wide one never is', async () => {
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device)
  const { labels, draw } = recorder(gpu, lighting)
  const frame = (narrow: boolean) => draw({ narrow })
  assert.equal(frame(true), false, 'unlit while the narrow program compiles')
  await lighting.settle()
  assert.equal(frame(true), true)
  // The wide twin compiled beside the narrow one: a scene past the lists is lit at once, and
  // never by the narrow program.
  assert.equal(frame(false), true, 'the wide twin is ready with the narrow program')
  assert.equal(frame(true), true)
  assert.deepEqual(labels(), ['DIRECT_NARROW', 'DIRECT', 'DIRECT_NARROW'])
  lighting.dispose()
})

test('a narrow scene whose lamp comes to take a shadow, or whose capture lands, is lit by the wide twin while its own program compiles: the main view’s image never unlit, a page view drawn after it in the tick waiting for nothing', async () => {
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device)
  const { labels, draw } = recorder(gpu, lighting)
  const lights = {} as GPUBuffer
  // A shadowed sun, no local light, no capture made: the narrow program of that key, its wide twin beside it.
  const sun = { narrow: true, localless: true, captureless: true, lobeless: true }
  draw(sun)
  await lighting.settle()
  draw(sun)
  /** One tick of two views on the shared lighting: the main view's image, then whether the page
   *  view's hold waits for a program (`litProgramPending`: the main view's bind left none lit, or
   *  the program of the key still compiles with none to lend) and its image. */
  const tick = (key: typeof sun) => [
    draw(key),
    !lighting.usesContract || !!lighting.awaited({ lights, ...key }),
    draw(key),
  ]
  // A shadowed lamp added: its key leaves out no local light's shadow code.
  const lamp = { ...sun, localless: false }
  assert.deepEqual(tick(lamp), [true, false, true], 'the lamp’s tick: both views lit, none held')
  await lighting.settle()
  draw(lamp)
  // A reflection capture made: its key reads the captures.
  const captured = { ...lamp, captureless: false }
  assert.deepEqual(tick(captured), [true, false, true], 'the capture’s tick: the same')
  await lighting.settle()
  draw(captured)
  assert.deepEqual(
    labels().map((label) => (label.startsWith('DIRECT_NARROW') ? 'narrow' : label)),
    [
      'narrow',
      'DIRECT_LOBELESS',
      'DIRECT_LOBELESS',
      'narrow',
      'DIRECT_LOBELESS',
      'DIRECT_LOBELESS',
      'narrow',
    ],
    'each key’s own narrow program once it lands, the wide twin in the tick before',
  )
  lighting.dispose()
})

test('a scene with no shadow slot is lit with no shadow code, a shadowed one never is (#1249)', async () => {
  const unshadowed = contractLightingShader(false, { unshadowed: true, lobeless: true })
  assert.doesNotMatch(unshadowed, /shade=shadowFactor\(/, 'no shadow read')
  assert.match(contractLightingShader(false), /let shade=shadowFactor\(/)
  const gpu = fakeDevice(),
    { device } = gpu
  const lighting = await createDeferredLighting(device)
  const { labels, draw } = recorder(gpu, lighting)
  const frame = (unshadowed: boolean) => draw({ unshadowed })
  frame(true)
  await lighting.settle()
  // The twin with shadow code compiled beside it: a light that takes a shadow is lit at once.
  frame(true)
  frame(false)
  frame(true)
  assert.deepEqual(labels(), ['DIRECT_UNSHADOWED', 'DIRECT', 'DIRECT_UNSHADOWED'])
  lighting.dispose()
})

test('the opaque resolve binds the ambient occlusion and applies it by the view’s mode, a pixel with none as it was', () => {
  const at = (entries: GPUBindGroupLayoutEntry[]) =>
    entries.find((entry) => entry.binding === DEFERRED_BINDINGS.ambientOcclusion)
  const indirect = (bounce: boolean) =>
    indirectLayoutEntries({ bounce, skyShadowing: false, lobes: false })
  assert.equal(at(indirect(true))?.texture?.sampleType, 'unfilterable-float')
  assert.equal(at(indirect(false)) !== undefined, true, 'the direct program too')
  assert.equal(at(unlitLayoutEntries()), undefined, 'the unlit view binds none')
  for (const bounce of [false, true]) {
    const code = contractLightingShader(bounce)
    assert.match(
      code,
      new RegExp(`@binding\\(${DEFERRED_BINDINGS.ambientOcclusion}\\) var ambientOcclusion:`),
    )
    assert.match(code, /indirect\[0\]\*occlusion\.bounce/)
    assert.match(
      code,
      bounce
        ? /resolvedIndirect\(coord,albedo,base\.a,normal\.a,N,V,P,occlusion\.sky,occlusion\.both,foliage\)/
        : /resolvedReflection\(coord,base\.rgb,base\.a,occlusion\.both,N,V,normal\.a\)/,
      'the reflection the field answered goes under the occlusion, in either program',
    )
    assert.match(code, /emissive\.rgb\*occlusion\.emission/)
    // The direct program lights the sky under the one visibility its thin back shares (`skyVis`), the same sum `environmentLighting` makes.
    assert.match(
      code,
      bounce
        ? /environmentLighting\(albedo,base\.a,N,occlusion\.sky\)/
        : /environmentLightingWith\(albedo,base\.a,N,occlusion\.sky,PI\*skyLightDiffuseOccluded\(skyVis\)\)/,
    )
  }
  // The four factors by mode: none, the scene's (emission by the share, the sky by the smaller), the probes'; the
  // specular's is the material's and the image's together wherever one is drawn.
  const read = (mode: number, share: number, seen: number) =>
    shaderRun<{ ambientOcclusionApplied: (c: number[], ao: number) => Record<string, number> }>(
      wgslModule(AMBIENT_OCCLUSION_READ_WGSL),
      ['ambientOcclusionApplied'],
      {
        view: { views: [0, mode, share, 0] },
        textureLoad: () => [seen, 0, 0, 1],
        ambientOcclusion: 'texture',
      },
    ).ambientOcclusionApplied([3, 4], 0.8)
  assert.deepEqual(read(0, 1, 0.5), { emission: 1, sky: 0.8, bounce: 1, both: 0.8 })
  assert.deepEqual(read(1, 1, 0.5), { emission: 0.4, sky: 0.5, bounce: 1, both: 0.4 })
  assert.deepEqual(read(1, 0.5, 0.5), { emission: 0.7, sky: 0.5, bounce: 1, both: 0.4 })
  assert.deepEqual(
    read(1, 0, 0.5),
    { emission: 1, sky: 0.5, bounce: 1, both: 0.4 },
    'a static fraction of none leaves the emission, not the reflection',
  )
  assert.deepEqual(read(2, 0.5, 0.4), { emission: 1, sky: 0.8, bounce: 0.7, both: 0.8 * 0.4 })
})

test('the reflection the field answers is lifted by the facing and the roughness: saturate(pow(N·V + AO, roughness²) − 1 + AO)', () => {
  const { ambientSpecularOcclusion } = shaderRun<{
    ambientSpecularOcclusion: (ao: number, N: number[], V: number[], rough: number) => number
  }>(wgslModule(AMBIENT_SPECULAR_OCCLUSION_WGSL), ['ambientSpecularOcclusion'], {})
  const reference = (facing: number, ao: number, rough: number) =>
    Math.min(Math.max(Math.pow(facing + ao, rough * rough) - 1 + ao, 0), 1)
  const toward = (facing: number) => [Math.sqrt(1 - facing * facing), 0, facing]
  for (const [facing, ao, rough] of [
    [0.5, 0.5, 0.5],
    [0.2, 0.5, 0.8],
    [0.9, 0.3, 1],
    [0.6, 0.9, 0.1],
    [0.1, 0.05, 0.6],
  ])
    assert.ok(
      Math.abs(
        ambientSpecularOcclusion(ao, [0, 0, 1], toward(facing), rough) -
          reference(facing, ao, rough),
      ) < 1e-6,
      `N·V ${facing}, occlusion ${ao}, roughness ${rough}`,
    )
  for (const [facing, rough] of [
    [0.3, 0.7],
    [1, 0],
    [0, 1],
  ])
    assert.equal(ambientSpecularOcclusion(1, [0, 0, 1], toward(facing), rough), 1, 'none occludes')
  const none = ambientSpecularOcclusion(0, [0, 0, 1], [1, 0, 0], 0)
  assert.ok(
    Number.isFinite(none) && none === 0,
    'a grazing, fully occluded mirror: no NaN from pow(0, 0)',
  )
})
