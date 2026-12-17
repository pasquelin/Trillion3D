// How the cover is lit (`groundCover.ts`, `canopy.ts`): the fine grass seen as a canopy of its depth,
// shaded by the blades' own law and darker near the eye than the blades over it; a page's own shading
// model kept, a terrain's canopy lit as one whatever model it names.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import { isProgram, programOf } from '../../../materials/graph/surfaceProgram.ts'
import { hostSurface } from '../../../session/world/materials/surface.ts'
import { shadeGraph } from '../../../visibility/shader/shadeGraphWgsl.ts'
import { CANOPY_SHADING_MODEL } from '../../../materials/surface/canopy.ts'
import { type TerrainState } from '../state.ts'
import { bladeLeafArea, bladeOcclusion } from './blades/blade.ts'
import { variety } from './blades/seed.fixture.ts'
import {
  coverGraph,
  coveredSurface,
  fineDepth,
  fineLit,
  coverValues,
  holdGroundCover,
} from './groundCover.ts'
import {
  near,
  bladeMean,
  FOCAL,
  DEFAULT_VALUES,
  pageGraph,
  standIn,
  covered,
} from './groundCover.fixture.ts'

test('the fine grass is seen as a canopy of its depth, shaded by the blades’ own law', () => {
  for (const blades of [variety(), variety({ density: 40000 }, { height: [0.5, 0.9] })])
    for (const fine of [0.3, 0.85, 1])
      for (const w of [1, 0.5]) {
        const values = coverValues(blades, 1)
        values.rings[2] = fine
        const mu = fineDepth(values, w)
        // What is seen from above at the depth τ, `e^−τ dτ`, shaded as a blade's root under the
        // blades' canopy and the fine grass above it (`bladeOcclusion`), summed by Simpson's rule.
        const steps = 20000,
          h = mu / steps
        let sum = 0
        for (let i = 0; i <= steps; i++) {
          const tau = i * h,
            weight = i === 0 || i === steps ? 1 : i % 2 ? 4 : 2
          const shade = bladeOcclusion({ leafArea: bladeLeafArea(blades) * w + tau }, 0)
          sum += weight * Math.exp(-tau) * shade
        }
        const mean = (sum * h) / 3 / (1 - Math.exp(-mu))
        assert.ok(
          near(fineLit(values, w, mu) / mu, mean, 1e-6),
          `L ${bladeLeafArea(blades)}, g ${fine}, w ${w}: ${fineLit(values, w, mu) / mu} ≠ ${mean}`,
        )
      }
  // None where it has no depth: the cover of before, bit for bit.
  assert.equal(fineLit(DEFAULT_VALUES, 1, 0), 0)
})

test('near the eye the fine grass reads darker than the blades over it, as their shaded foot does', () => {
  const blades = variety()
  const values = coverValues(blades, 1)
  const luminance = (c: readonly number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
  for (const w of [1, 0.6]) {
    const ground = [0.3, 0.2, 0.1]
    const seen = coveredSurface({ colour: ground, roughness: 0.9 }, [{ values, w }], 5, 0.3, FOCAL)
    // The fine grass alone near the eye, every blade drawn: its colour the blades' mean at
    // `COVER_HEIGHT`, seen through its own depth.
    const under = seen.colour.map((c, k) => (c - ground[k]! * (1 - seen.cover)) / seen.cover)
    // The blades over it, their colour along their height over the ground they stand on, each
    // shaded by their canopy at its height.
    let mean = 0
    for (let i = 0; i < 100; i++)
      mean += luminance(bladeMean(blades, seen.colour, w, (i + 0.5) / 100))
    mean /= 100
    const ratio = luminance(under) / mean
    assert.ok(ratio <= 1 && ratio > 0.5, `w ${w}: the fine grass ${ratio} of the blades`)
  }
})

test('a page that picks its own shading model or thin sheet keeps them: its cover is lit as a level ground', () => {
  for (const output of ['shadingModel', 'subsurfaceColor'] as const) {
    const page = pageGraph()
    const own = output === 'shadingModel' ? page.constant(1) : page.constant(0.2, 0.3, 0.1)
    page.output(output, own)
    const g = coverGraph(page, [1])!
    assert.deepEqual(g.outputs[output], page.outputs[output], `its own ${output}`)
    assert.equal(
      output === 'shadingModel' ? g.outputs.subsurfaceColor : g.outputs.shadingModel,
      undefined,
      'no canopy laid beside it',
    )
  }
  // A page of neither lays the canopy.
  const g = coverGraph(pageGraph(), [1])!
  assert.ok(g.outputs.shadingModel && g.outputs.subsurfaceColor)
})

test('the canopy a terrain’s material wears is lit as one by its surface, whatever model it names or not', () => {
  /** What the resolve of the surface the terrain wears does of its graph's model (`shadeGraph`),
   *  the surface declared as the session declares it (`hostSurface`). */
  const resolved = (state: TerrainState) => {
    const surface = hostSurface(state.worn)
    const program = programOf(surface)
    assert.ok(isProgram(program), 'the covered graph compiles')
    return { surface, model: shadeGraph(program.compiled).model }
  }
  const lays = `mgModel==${CANOPY_SHADING_MODEL}`
  for (const shadingModel of [undefined, 'fromMaterialExpression'] as const) {
    const material = new Material('meshStandard', shadingModel ? { shadingModel } : {})
    material.graph = pageGraph()
    const { state, entry } = covered(material)
    const { world, image } = standIn()
    holdGroundCover(world, state, undefined, [entry])
    image(state)
    const { surface, model } = resolved(state)
    assert.equal(surface.modelFromGraph, true, `${shadingModel}: its graph picks the model`)
    assert.ok(model.includes(lays), `${shadingModel}: the canopy lit as the far blades`)
  }
  // A material that names its model keeps it: no canopy, nor a thin sheet read from its values.
  const material = new Material('meshStandard', { shadingModel: 'defaultLit' })
  material.graph = pageGraph()
  const { state, entry } = covered(material)
  const { world, image } = standIn()
  holdGroundCover(world, state, undefined, [entry])
  image(state)
  assert.equal(state.worn.graph!.outputs.shadingModel, undefined)
  assert.equal(state.worn.graph!.outputs.subsurfaceColor, undefined)
  assert.equal(resolved(state).surface.modelFromGraph, false)
  // Naming none afterwards lays it: the copy made again.
  material.shadingModel = undefined
  image(state)
  image(state)
  assert.ok(resolved(state).model.includes(lays), 'named none since: the canopy laid')
})
