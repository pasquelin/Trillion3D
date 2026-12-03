// What the HLOD bake reads a material graph through, written once in the engine's WGSL
// (`packages/sdk-browser/src/materials/graph/bake/bakeWgsl.ts`: the graph's context, the colour read
// and the point and outputs the bake gives, over the runtime's own declarations) and printed whole,
// its declarations assembled as the engine's programs assemble them, into the bake's shaders
// (`../generate-shared-rules.ts`): a graph a job's host compiles for the bake stands on these, so
// the compiler runs the very functions a page draws the graph with. The graphs the compiler's tests
// bake are printed beside, as the host translates them.
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { bakeGraph } from '../../../packages/sdk-browser/src/materials/graph/bake/bakeProgram.ts'
import { BAKE_PRELUDE } from '../../../packages/sdk-browser/src/materials/graph/bake/bakeWgsl.ts'
import { header } from './statements.ts'

const SOURCES = [
  'packages/sdk-browser/src/materials/graph/bake/bakeWgsl.ts',
  'packages/sdk-browser/src/materials/graph/programText.ts',
  'packages/sdk-browser/src/materials/graph/instanceWgsl.ts',
  'packages/sdk-browser/src/materials/graph/noiseWgsl.ts',
]

/** The bake's graph context, `hlod/flatten/bake/gpu/graph_context.wgsl`. */
export const bakeGraphWgsl = () =>
  `${header(SOURCES, '//')}\n\n${wgslModule(...BAKE_PRELUDE).trim()}\n`

/**
 * The graphs the compiler's tests bake, as a job's host translates them (`bakeGraph`), each beside
 * what it must bake as:
 * - `tinted`, the image `tinted.png` read as stored times a colour, with a roughness, a metallic
 *   and an emission — the plain material its test bakes beside it holds the same —; `turned`, the
 *   same image placed as glTF's `KHR_texture_transform` places it (stretched, turned, slid); and
 *   `flipped`, its rows read from the last, the engine's default — the plain material reading the
 *   image turned upside down;
 * - `bumped`, a colour and the normal map `bumps.png`, its second component turned as the engine
 *   turns a glTF material's on a frame rebuilt from the triangle (`surfaceRecord.ts`'s `relief`):
 *   the plain material wearing the map;
 * - `placed`, its place in the world a tenth as its colour;
 * - `cutout`, an opacity of a quarter and a mask its first texture coordinate; `clipped`, the same
 *   on a material whose own clip value is 0.6 (`opacityMaskClipValue`);
 * - `clock`, red, glowing by the time, which its bake freezes;
 * - `faded`, white, its opacity alone reading the time: frozen where a surface blends, read by no
 *   compile of a surface that does not.
 */
function testGraphs() {
  const tinted = material.graph('surface')
  const read = tinted.textureSample(undefined, {})
  const colour = tinted.multiply(tinted.channel(read, 'rgb'), tinted.constant(0.5, 0.25, 1))
  tinted.output('baseColor', colour)
  tinted.output('roughness', tinted.constant(0.7))
  tinted.output('metallic', tinted.constant(0.2))
  tinted.output('emissive', tinted.constant(0.3, 0.1, 0))
  const stored = { image: 'tinted.png', flipY: false }
  const placement = {
    repeat: [2, 3],
    offset: [0.25, 0.5],
    rotation: 0.3,
    repeatFirst: true,
  } as const
  const bumped = material.graph('surface')
  const bumps = bumped.textureSample(undefined, {})
  const unpacked = bumped.multiply(bumped.channel(bumps, 'rgb'), bumped.constant(2))
  bumped.output('baseColor', bumped.constant(0.8, 0.6, 0.4))
  const signed = bumped.subtract(unpacked, bumped.constant(1))
  bumped.output('normal', bumped.multiply(signed, bumped.constant(1, -1, 1)))
  const placed = material.graph('surface')
  placed.output('baseColor', placed.multiply(placed.worldPosition(), placed.constant(0.1)))
  const cutout = material.graph('surface')
  cutout.output('baseColor', cutout.constant(0.2, 0.4, 0.6))
  cutout.output('opacity', cutout.constant(0.25))
  cutout.output('opacityMask', cutout.componentMask(cutout.texCoord(), 'r'))
  const clock = material.graph('surface')
  clock.output('baseColor', clock.constant(1, 0, 0))
  clock.output('emissive', clock.multiply(clock.constant(1, 1, 1), clock.time()))
  const faded = material.graph('surface')
  faded.output('baseColor', faded.constant(1, 1, 1))
  faded.output(
    'opacity',
    faded.add(faded.multiply(faded.time(), faded.constant(0.5)), faded.constant(0.25)),
  )
  return {
    tinted: bakeGraph({ graph: tinted, textures: { [read.node]: stored } }),
    turned: bakeGraph({ graph: tinted, textures: { [read.node]: { ...stored, ...placement } } }),
    flipped: bakeGraph({ graph: tinted, textures: { [read.node]: { image: 'tinted.png' } } }),
    bumped: bakeGraph({
      graph: bumped,
      textures: { [bumps.node]: { image: 'bumps.png', colorSpace: 'linear', flipY: false } },
    }),
    placed: bakeGraph({ graph: placed }),
    cutout: bakeGraph({ graph: cutout }),
    clipped: bakeGraph({ graph: cutout, opacityMaskClipValue: 0.6 }),
    clock: bakeGraph({ graph: clock }),
    faded: bakeGraph({ graph: faded }),
  }
}

/** The compiler's test graphs, `src/tests/graphs.json`. */
export const bakeGraphsJson = () => `${JSON.stringify(testGraphs(), null, 2)}\n`
