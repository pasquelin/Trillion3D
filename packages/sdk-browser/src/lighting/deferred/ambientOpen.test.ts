// Each direction of a pixel gives one light where the screen's rays gather it (#1679): the surface's a ray met, or the ambient light
// (the ambient, hemisphere and probe lights, a function of the normal alone) where it met none. The ambient light came whole through
// the directions the rays had answered too, so a wall beside a pixel lit it twice and the bounce added a white the scene has not
// (`tests/gpu/ghost/screen-trace.gpu.ts`'s chart, whose room stands under a hemisphere light).
//
// Mutants, red: in `indirectPassWgsl.ts`, `ambientOpen` read as `occlusion.sky`; in `preLight.ts`, `opensAmbient` false.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule, wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { packLight } from '../../gpu/core/smallFloatWgsl.ts'
import { screenIndirectSource } from '../../frame/render/preLight.ts'
import { screenIndirectWgsl } from '../bounce/screen/indirectWgsl.ts'
import { wordsMode } from '../bounce/screen/indirectWords.ts'
import { SP_BENT_WGSL } from '../bounce/screen/historyWgsl.ts'
import { indirectPassWgsl } from './indirectPassWgsl.ts'
import { TILE_CLASS } from './tileClass.ts'
import { screenView } from '../screenSpaceTracing/screenView.fixture.ts'

const { packLight: pack } = shaderRun<{ packLight: (rgb: number[]) => number }>(
  packLight,
  ['packLight'],
  {},
)
const { spBentPack } = shaderRun<{ spBentPack: (v: number[]) => number }>(
  SP_BENT_WGSL.text,
  ['spBentPack'],
  {},
)

/** The mode the screen's indirect light tells the lighting (`viewProbes.w`). */
const SCREEN = wordsMode(
  screenIndirectSource({ gpu: {} } as Parameters<typeof screenIndirectSource>[0], {} as never),
)
/** The one of a source whose openness is not its rays' (the reservoirs'). */
const OTHER = SCREEN & 6

/** The irradiance of a pixel whose rays met a surface of radiance `wall` over pi in the share `met` of its directions, under an ambient light of
 *  irradiance `ambient` and an occlusion `ao` of its own, in the view's mode `mode`; `gathered` whether any ray left it. */
function irradiance(
  mode: number,
  met: number,
  wall: number,
  ambient: number,
  ao = 1,
  gathered = true,
) {
  const word = gathered
    ? [pack([wall * met, wall * met, wall * met]), 0, 0, spBentPack([0, 0, 1 - met])]
    : [0, 0, 0, 0]
  const { lit } = shaderRun<{ lit: (coord: number[], ambient: number, ao: number) => number }>(
    wgslProgram(
      'fn lit(coord:vec2i,ambient:f32,ao:f32)->f32{return screenIndirectAt(coord).r+ambient*screenAmbientOpen(coord,ao);}',
      [screenIndirectWgsl(false)],
    ),
    ['lit'],
    {
      view: { preExposure: [1, 1, 0, 0], viewProbes: [1, 1, 1, mode] },
      screenIndirect: {},
      textureDimensions: () => [4, 4],
      textureLoad: () => word,
    },
  )
  return lit([1, 1], ambient, ao)
}
const near = (seen: number, want: number, what: string) =>
  assert.ok(Math.abs(seen - want) < 0.02, `${what}: ${seen} for ${want}`)

test('a near wall of the ambient light’s own radiance adds nothing to a pixel, however much of its view it takes', () => {
  for (const met of [0, 0.25, 0.5, 0.75]) near(irradiance(SCREEN, met, 1, 1), 1, `met ${met}`)
})

test('a near wall gives its own light in the place of the ambient light it hides: a black one takes it, a brighter one adds the rest', () => {
  near(irradiance(SCREEN, 0.5, 0, 1), 0.5, 'black')
  near(irradiance(SCREEN, 0.5, 3, 1), 2, 'three times as bright')
})

test('the surface’s and the image’s occlusion hides the same directions: the smaller share alone is left, never their product', () => {
  near(irradiance(SCREEN, 0.5, 0, 1, 0.75), 0.5, 'the rays hide more')
  near(irradiance(SCREEN, 0.5, 0, 1, 0.25), 0.25, 'the surface hides more')
})

test('the ambient light stays whole where no ray left the pixel, and under a gather whose openness is not its rays’', () => {
  near(irradiance(SCREEN, 0, 0, 1, 1, false), 1, 'no ray')
  near(irradiance(OTHER, 0.5, 0, 1), 1, 'another gather')
})

test('the indirect pass that reads the gathered light puts every ambient light under that share, and the one that reads none keeps its own', () => {
  const base = { skyShadowing: false, tileClass: TILE_CLASS.simple }
  const read = wgslModule(indirectPassWgsl({ ...base, bounce: true }))
  assert.match(read, /let ambientOpen=screenAmbientOpen\(coord,occlusion\.sky\);/)
  assert.match(read, /environmentLighting\(albedo,base\.a,N,ambientOpen\)/)
  assert.match(read, /bakedLightVolumeLighting\(coord,albedo,base\.a,ambientOpen\)/)
  assert.doesNotMatch(wgslModule(indirectPassWgsl({ ...base, bounce: false })), /ambientOpen/)
})

// Mutant, red: a white texture handed in the place of the rays' own openness (`stage.ts`): the ambient light came whole.
test('without its denoiser, the screen’s light still hands the openness its rays wrote', () => {
  const { handed, written } = screenView({ screenGiDenoiser: false }).openness()
  assert.equal(handed, written)
})
