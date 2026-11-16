// What a copy of a model's instances gives a translucent graph rides the fourth lane of the
// barycentric weights (`copyLane.ts`): the vertex stage measures the fade from the eye to the centre
// of the item's bounds, as the opaque resolve measures it, and packs it with the random number; the
// fragment reads both back, whole up to the rounding of an interpolation. A module whose graphs read
// none hands over three weights, as before, and reads no word of the item more.
import '../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { copyRandomOf } from '../session/world/models/copyData.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { toHalf } from '../../../math/src/float/half.ts'
import { BLEND_COPY_LANE_WGSL, BLEND_COPY_OF_WGSL, withCopies } from './copyLane.ts'
import { BLEND_ITEM_WGSL } from './items.ts'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { NO_VERTEX_WORDS } from './cloudVertexText.ts'
import { NO_WPO } from '../materials/graph/wpoProgram.ts'
import { blendGraphs } from './graphWgsl.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf, type SurfaceProgram } from '../materials/graph/surfaceProgram.ts'
import { wgslSource } from '../../../math/src/wgsl/source.fixture.ts'
import { graphRastersOf } from '../materials/graph/graphRasters.ts'
import { blendWpo } from '../visibility/shader/wpoSets.ts'

const MODULE = wgslModule(
  wgslBlock('COPY_LANE_RUN', [BLEND_ITEM_WGSL, BLEND_COPY_LANE_WGSL, BLEND_COPY_OF_WGSL], ''),
)

/** The lane of an item placed 100 m along x, its bounds centred at its origin, fading from 40 to
 *  60 m, drawing `random`, seen from `metres` along x past it; and the lane read back, `noise` off. */
function lane(random: number, metres: number, noise = 0) {
  const run = shaderRun<{
    blendCopyLane(it: object): number
    blendCopyOf(lane: number): number[]
  }>(MODULE, ['blendCopyLane', 'blendCopyOf'], { uni: { eye: [100 + metres, 0, 0] } })
  const it = {
    world: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 100, 0, 0, 1]),
    wpoCentre: [0, 0, 0],
    random,
    fade: (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0,
  }
  return run.blendCopyOf(run.blendCopyLane(it) + noise)
}

test('the fragment reads back the random number and the share faded away, whole up to an interpolation’s rounding', () => {
  for (const noise of [-3, 0, 3]) {
    const [random, fadeOut] = lane(0.618034, 55, noise)
    assert.ok(Math.abs(random! - 0.618034) <= 0.5 / 16384, `random ${random} at ${noise}`)
    assert.ok(Math.abs(fadeOut! - 0.75) <= 3.5 / 511, `fade ${fadeOut} at ${noise}`)
  }
  assert.deepEqual(lane(0, 30), [0.5 / 16384, 0], 'nearer than its start: nothing taken away')
  // A copy's number, drawn at a part's middle, reads back as itself: the opaque passes' value.
  const held = copyRandomOf(0.618034)
  for (const noise of [-3, 0, 3]) assert.equal(lane(held, 55, noise)[0], held, `at ${noise}`)
  // The last part of the random numbers reads back under 1, as the reference's draws are.
  for (const last of [0.99999, 1]) {
    const [random, fadeOut] = lane(last, 500, 3)
    assert.equal(random, 16383.5 / 16384, `${last} in the last part`)
    assert.equal(fadeOut, 1, 'past its end: all of it')
  }
})

test('the vertex stage writes the lane where a graph reads it, none elsewhere; the graph reads it back', () => {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.multiply(graph.constant(1, 1, 1), graph.perInstanceRandom()))
  graph.output('opacity', graph.perInstanceFadeAmount())
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program))
  const plain = material.graph('surface')
  plain.output('opacity', plain.constant(0.5))
  const other = programOf({ graph: plain, transparent: true })
  assert.ok(isProgram(other))
  const vertex = (programs: SurfaceProgram[]) =>
    wgslModule(
      blendVertexWgsl(true, undefined, withCopies(NO_VERTEX_WORDS, programs), NO_WPO, true),
    )
  const copies = vertex([other, program])
  assert.ok(copies.includes('out.bary=vec4f(cornerBarycentric(local%3u),blendCopyLane(it));'))
  assert.match(copies, /@location\(6\) bary:vec4f/)
  // Its items read through the copies' record (32 words); a module whose graphs read none, through
  // the record of 28 words it ever read.
  assert.match(copies, /wpoCentre:vec3f,opacityClip:f32,random:f32,fade:u32,\}/)
  // A module whose graphs read none: the three weights, no fourth lane, no word of the copy read,
  // the items through the record of 28 words. The page record's padding names its own `random`
  // and `fade` (`PageInfo`), which every module declares: the item record alone is looked at.
  for (const none of [vertex([other]), vertex([])]) {
    assert.ok(none.includes('out.bary=cornerBarycentric(local%3u);'))
    assert.match(none, /@location\(6\) bary:vec3f/)
    assert.doesNotMatch(
      none,
      /fn blendCopyLane|fn mgInstanceFadeOut|\bit\.random|\bit\.fade|struct BlendItem\{[^}]*random:f32/,
    )
  }
  assert.match(
    wgslSource(blendGraphs([program], true).decl),
    /mgInstance=blendCopyOf\(in\.bary\.w\);/,
  )
})

/** A surface's graph. */
type Graph = ReturnType<typeof material.graph>

test('a translucent offset reads a copy’s random number and fade from its item, as the raster’s from the drawn cluster’s record', () => {
  const offsetBy = (amount: (g: Graph) => ReturnType<Graph['time']>) => {
    const graph = material.graph('surface')
    graph.output('opacity', graph.constant(0.5))
    graph.output('worldPositionOffset', graph.multiply(graph.constant(0, 1, 0), amount(graph)))
    const surface = { graph, transparent: true }
    const program = programOf(surface)
    assert.ok(isProgram(program))
    const offsets = blendWpo(graphRastersOf([surface]), [program])
    assert.equal(offsets.programs.length, 1, 'the offset held')
    return wgslModule(
      blendVertexWgsl(true, undefined, withCopies(NO_VERTEX_WORDS, [program]), offsets, true),
    )
  }
  const copies = offsetBy((g) => g.perInstanceRandom())
  // The page the offset is evaluated over takes the item's words, as the decode gives the raster's.
  assert.match(copies, /page\.random=it\.random;page\.fade=it\.fade;/)
  assert.match(copies, /mgInstance=vec2f\(page\.random,mgInstanceFadeOut\(page\.fade,/)
  assert.doesNotMatch(
    offsetBy((g) => g.time()),
    /it\.random|it\.fade/,
    'an offset of no copy reads none',
  )
})
