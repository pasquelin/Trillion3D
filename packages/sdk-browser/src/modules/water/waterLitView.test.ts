// The thin water under a view of the lit image (`BlendView.lightView`) shows the term the view shows of an opaque surface, by
// the same rules (`../../lighting/direct/litViewWgsl.ts`): its fragment (`waterFragment`) run as its shipped text runs, its lights,
// volume and sun stood in for and watched; the lit image as before.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { LIT_VIEW } from '../../lighting/direct/litViewWgsl.ts'
import { close } from '../../blend/blendModel.fixture.ts'
import {
  DIFFUSE_GREY,
  GREY,
  NONE,
  VIEW_KEY,
  exposed,
  fragment,
  surface,
  watcher,
} from '../../blend/litView.fixture.ts'
import { blendShader } from '../../blend/shader.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { waterWgsl } from './waterStageWgsl.ts'

const WATER = blendShader(VIEW_KEY, { water: waterWgsl(VIEW_KEY) })

/** The water whose graph sets the surface's specular reflectance. */
const graph = material.graph('surface')
graph.output('scatteringCoefficients', graph.constant(0.01, 0.02, 0.03))
const GRAPHS = [programOf({ graph, transparent: true })].filter(isProgram)
const GRAPH_WATER = blendShader(VIEW_KEY, { water: waterWgsl(VIEW_KEY, GRAPHS), graphs: GRAPHS })

/** The walk of the lights the water ships. */
const WALK = ['declaredLightingApart', 'sliceLightingApart']

/** The water's fragment under the view `code` (`waterFragment`), its lights, volume and sun stood in for; `walked`, the lights walked as
 *  they ship over stand-ins of their terms, and what else the fragment reads; where the temporal pass takes the bed where it was read
 *  (`placed`), and over a bed of which it shows most (`bend`). */
function waterView(
  code: number,
  {
    walked,
    placed = 0,
    bend = 0,
    steady = true,
    text = WATER,
  }: {
    walked?: { names: string[]; scope: object }
    placed?: number
    bend?: number
    steady?: boolean
    text?: string
  } = {},
) {
  const { calls, watched, count } = watcher()
  const none = { none: true },
    noSun = { noSun: true },
    noBed = { noBed: true },
    seen = { bend, place: [0, 0] }
  const run = shaderRun<{ waterFragment: (...args: unknown[]) => Record<string, unknown> }>(
    text,
    ['waterFragment', ...(walked?.names ?? [])],
    {
      uni: { lightView: code, roughDiffuse: 0, shadingAccurate: 0 },
      water: {
        depthRow: [0, 0, 0, 1],
        filters: [0, 0, 0, 0],
        modes: [0, 0, 0, 0],
        fogs: [0, 0, 0, 1],
        refraction: [0, 0, 0, placed],
      },
      discard: undefined,
      surfaceModel: 0,
      WATER_NONE: none,
      WATER_NO_SUN: noSun,
      WaterOut: (...[color, request, normal, specular, sun]: unknown[]) => ({
        color,
        request,
        normal,
        specular,
        sun,
      }),
      fwidth: () => NONE,
      dpdxFine: () => 0,
      dpdyFine: () => 0,
      blendGrads: () => ({}),
      blendBase: () => [1, 1, 1, 1],
      waterKeeps: () => true,
      blendLayerBegin: () => surface(),
      blendDiagnosticOut: () => ({ color: NONE }),
      blendToEye: () => [0, 0, 1],
      holdoutPrimitive: () => false,
      ...(walked
        ? {}
        : {
            declaredLightingApart: watched('declaredLightingApart', () => ({
              diffuse: [0.1, 0.1, 0.1],
              specular: [1, 4, 0],
            })),
          }),
      translucentGiIrradiance: () => [0.3, 0.3, 0.3],
      lambertDiffuse: watched('lambertDiffuse', () => [0.01, 0.01, 0.01]),
      environmentLighting: watched('environmentLighting', () => [0.02, 0.02, 0.02]),
      environmentIrradiance: () => [0.5, 0.5, 0.5],
      environmentBrdf: watched('environmentBrdf', () => [0.04, 0.04, 0.04]),
      envBrdfF90: () => 1,
      WATER_NO_READ: noBed,
      WATER_STEADY_BED: steady,
      WATER_NOT_SEEN: { bend: 0, place: [0, 0] },
      waterBed: watched('waterBed', () => ({ bed: true })),
      waterVolume: watched('waterVolume', () => ({
        luminance: [0.05, 0.05, 0.05],
        sunLuminance: NONE,
        seen,
      })),
      waterKeepSun: () => {},
      waterSunOf: watched('waterSunOf', () => noSun),
      preExposedClipped: (c: number[]) => exposed(c),
      preExposed: (c: number[]) => exposed(c),
      ...walked?.scope,
    },
  )
  const out = run.waterFragment(fragment(), true)
  return { out, calls, count, none, noSun }
}

/** The reflectance and flag a fragment wrote, read back from the bytes of their integer target as the composite reads
 *  them (`waterSpecularBytes`, `fsWaterComposite`), and the rounding of a byte they are held within. */
const reflectanceOf = (out: Record<string, unknown>) =>
  (out.specular as number[]).map((byte) => byte / 255)
const BYTE = 0.5 / 255
/** The flag of water that shows no bed (`waterFlag`): the volume run here tells none. */
const FLAG = 1

test('the water under each view: lit on the grey, its reflection alone, its shadows’ share raw, its indirect light and an ambient-lit volume', () => {
  // The lit image: its own colour and emission, the composite reading its reflectance.
  const beauty = waterView(0)
  assert.deepEqual(beauty.calls.declaredLightingApart[0].slice(0, 2), [[0.6, 0.2, 0.1], 0])
  close(reflectanceOf(beauty.out), [0.04, 0.04, 0.04, FLAG], 'beauty reflectance', BYTE)
  // Its emission, its lights' diffuse share, bounce and environment under its coverage, their specular share whole, the volume.
  const under = 0.4 * 0.13 + 0.05
  close(
    beauty.out.color as number[],
    [...exposed([0.5 + under + 1, 0.5 + under + 4, 0.5 + under]), 0],
    'beauty',
  )
  // The lighting view: lit as the lit image is, on the grey, no emission, no reflectance for the composite's reflection.
  const lighting = waterView(LIT_VIEW.lighting)
  assert.deepEqual(lighting.calls.declaredLightingApart[0].slice(0, 2), [GREY, 0])
  close(reflectanceOf(lighting.out), [0, 0, 0, FLAG], 'lighting reflectance')
  close(lighting.out.color as number[], [...exposed([under + 1, under + 4, under]), 0], 'lighting')
  assert.equal(lighting.count('waterSunOf'), 1)
  // The reflections' view: nothing of its own, its reflectance for the composite.
  const reflections = waterView(LIT_VIEW.reflections)
  assert.deepEqual(reflections.out.color, [0, 0, 0, 0])
  close(reflectanceOf(reflections.out), [0.04, 0.04, 0.04, FLAG], 'reflections reflectance', BYTE)
  assert.deepEqual(reflections.out.sun, [0, 0, 0, 1])
  for (const name of ['declaredLightingApart', 'waterBed', 'waterVolume', 'waterSunOf'])
    assert.equal(reflections.count(name), 0, name)
  // The shadows' view: the share, raw, no composite.
  const shadows = waterView(LIT_VIEW.shadows)
  assert.deepEqual(shadows.out.color, [0.25, 0.25, 0.25, 0])
  assert.equal((shadows.out.specular as number[])[3], 0)
  assert.equal(shadows.count('waterVolume'), 0)
  assert.equal(shadows.count('waterBed'), 0)
  // The indirect diffuse view: the grey's indirect light under its coverage, the volume lit by no sun, no composite.
  const diffuse = waterView(LIT_VIEW.indirectDiffuse)
  assert.deepEqual(diffuse.calls.lambertDiffuse[0].slice(0, 2), [DIFFUSE_GREY, 0])
  const volume = diffuse.calls.waterVolume[0]
  assert.deepEqual(volume[0], { bed: true })
  assert.equal(volume[5], diffuse.noSun)
  assert.equal(volume[9], false)
  const indirect = 0.4 * 0.03 + 0.05
  close(diffuse.out.color as number[], [...exposed([indirect, indirect, indirect]), 0], 'indirect')
  assert.equal((diffuse.out.specular as number[])[3], 0)
  assert.equal(diffuse.count('declaredLightingApart'), 0)
  // The probes' irradiance: nothing.
  const bounce = waterView(LIT_VIEW.bounce)
  assert.equal(bounce.out, bounce.none)
  assert.deepEqual(Object.keys(bounce.calls), [])
})

test('water that shows its bed tells the temporal pass so in the length of its normal, read between four texels too', () => {
  const lengthOf = (placed: number, bend: number) =>
    Math.hypot(...(waterView(0, { placed, bend }).out.normal as number[]).slice(0, 3))
  assert.ok(lengthOf(1, 1.33) > 1.005, 'read at its own place')
  for (const [placed, bend] of [
    [0, 1.33],
    [1, 0],
  ] as const)
    assert.ok(Math.abs(lengthOf(placed, bend) - 1) < 1e-6, `${placed}, ${bend}: none told`)
  const { normal, specular } = waterView(0, { placed: 1, bend: 1.33, steady: false }).out
  assert.ok(Math.abs(Math.hypot(...(normal as number[]).slice(0, 3)) - 1) < 1e-6, 'the setting off')
  assert.equal((specular as number[])[3], 255, 'the setting off')
})

/** The share a light of rank `rank` gives, and what the fragment writes of three of them, the second the forward sun: each light's
 *  term asked once, the sun's in the target its shadow is laid on where a filter reads it, in the colour with the others else. */
test('the forward sun is lit once, in the separated target where a filter reads it, with the other lights else', () => {
  const share = (rank: number) => ({
    diffuse: [0.1, 0.1, 0.1].map((part) => part * (rank + 1)),
    specular: [1, 2, 4].map((part) => part * (rank + 1)),
  })
  for (const apart of [false, true]) {
    const asked: number[] = []
    const { out } = waterView(0, {
      walked: {
        names: WALK,
        scope: {
          water: {
            depthRow: [0, 0, 0, 1],
            filters: [0, +apart, 0, 0],
            fogs: [0, 0, 0, 1],
            modes: [0, 0, 0, 0],
            refraction: [0, 0, 0, 0],
          },
          directLights: { forwardRank: 2 },
          pagedShadowTraceAt: () => undefined,
          gridCell: () => 0,
          cellSlice: () => [0, 3],
          listedLight: (_: unknown, index: number) => index,
          listedDrawn: () => true,
          clothSurface: () => ({}),
          lobeSurface: () => ({}),
          lobeView: () => undefined,
          declaredLightSplit: (rank: number) => (asked.push(rank), share(rank)),
        },
      },
    })
    assert.deepEqual(asked, [0, 1, 2], `each light once, ${apart ? 'apart' : 'whole'}`)
    // The coverage weighs the diffuse share; emission, ambient light and volume beside, as in the lit image above.
    const beside = [0.5, 0.5, 0.5].map((emission) => emission + 0.4 * 0.03 + 0.05)
    const lit = (ranks: number[]) =>
      ranks
        .map(share)
        .reduce(
          (sum, { diffuse, specular }) => sum.map((c, i) => c + 0.4 * diffuse[i]! + specular[i]!),
          NONE as readonly number[],
        )
    const rest = lit(apart ? [0, 2] : [0, 1, 2]).map((c, i) => c + beside[i]!)
    close(out.color as number[], [...exposed(rest), 0], 'the colour')
    close(out.sun as number[], [...exposed([...lit(apart ? [1] : [])]), 1], 'the separated sun')
  }
})

test('the bed is looked for under the reflectance the water’s graph gives, as its light is', () => {
  const none = { flags: 0, scatter: NONE, absorb: NONE, refraction: 0 }
  for (const specular of [0, 0.5, 1]) {
    const scope = {
      declaredLightingApart: () => ({ diffuse: NONE, specular: NONE }),
      blendGrads: () => ({ graph: none }),
      blendLayerBegin: () => ({ ...surface(), specular }),
    }
    const { calls } = waterView(0, { text: GRAPH_WATER, walked: { names: [], scope } })
    close(
      calls.environmentBrdf[0][0] as number[],
      NONE.map(() => 0.08 * specular),
      `specular ${specular}`,
    )
  }
})
