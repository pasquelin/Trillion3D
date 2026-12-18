// The decal pass's program run in JavaScript: the back faces its box is drawn by, the fade and the
// lay that together lay the decal over a surface, the normal in the box's axes, and the context a
// graph reads.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { decalWgsl } from './decalWgsl.ts'
import { decalProgramOf, decalMasks, type DecalProgram } from './decalProgram.ts'
import { decalTargets } from './decalGpu.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const IDENTITY = new Mat(Array.from(IDENTITY_MATRIX4))
type Out = { base: number[]; normal: number[] }

/** The plain program's stages and helpers, run with the decal `given` at the point `point`. */
function plainRun(composite: boolean, given: object, point: object) {
  return shaderRun<{
    decalVs(i: number): number[]
    decalFade(at: number[]): Out
    decalLay(at: number[]): Out
    decalNormal(n: number[]): number[]
  }>(decalWgsl(undefined, composite), ['decalVs', 'decalFade', 'decalLay', 'decalNormal'], {
    decalGiven: given,
    decalView: { viewProj: IDENTITY, toward: [0.5, 0.5, 5, 1] },
    decalPoint: () => point,
    discard: 0,
  })
}

const GIVEN = {
  toWorld: IDENTITY,
  toUnit: IDENTITY,
  colour: [1, 0.5, 0, 0.25],
  emissive: [0, 0, 0, 0],
}
const INSIDE = { world: [0.5, 0.5, 0.5], unit: [0.5, 0.5, 0.5], inside: true }

test('the box is drawn by its back faces alone, whether the camera is past a face or inside its slab', () => {
  const run = plainRun(false, GIVEN, INSIDE)
  const drawn = (face: number) =>
    [0, 1, 2, 3, 4, 5].every((k) => run.decalVs(face * 6 + k).join() !== '0,0,2,1')
  // The camera stands at z = 5, past the far face of z, inside the slabs of x and y.
  assert.equal(drawn(4), true, 'the near face of z, seen from behind')
  assert.equal(drawn(5), false, 'the far face of z faces the camera')
  for (const face of [0, 1, 2, 3])
    assert.equal(drawn(face), true, `face ${face} of a slab the camera is in`)
  assert.deepEqual(run.decalVs(4 * 6 + 2), [1, 1, 0, 1], 'a corner of the near face of z')
})

test('the fade keeps one minus the opacity, the lay adds the outputs by it, a premultiplied decal as they are', () => {
  const blended = plainRun(false, GIVEN, INSIDE)
  assert.deepEqual(blended.decalFade([0, 0, 0, 1]).base, [0, 0, 0, 0.75])
  assert.deepEqual(blended.decalLay([0, 0, 0, 1]).base, [0.25, 0.125, 0, 0])
  const composite = plainRun(true, GIVEN, INSIDE)
  assert.deepEqual(composite.decalLay([0, 0, 0, 1]).base, [1, 0.5, 0, 0])
  assert.deepEqual(composite.decalFade([0, 0, 0, 1]).normal, [0, 0, 0, 0.75])
})

test('a decal’s normal is in its box’s axes, whatever the box’s size', () => {
  const scaled = new Mat([2, 0, 0, 0, 0, 0, 3, 0, 0, -4, 0, 0, 0, 0, 0, 1])
  const run = plainRun(false, { ...GIVEN, toWorld: scaled }, INSIDE)
  assert.deepEqual(run.decalNormal([0, 0, 1]), [0, -1, 0], 'out of the surface: the box’s z')
  assert.deepEqual(run.decalNormal([1, 0, 0]), [1, 0, 0])
  assert.deepEqual(run.decalNormal([0, 0, 0]), [0, -1, 0], 'none: the box’s z')
})

test('a graph decal reads its coordinate across the box and writes the outputs it wires', () => {
  const g = material.graph('deferredDecal')
  g.output('baseColor', g.appendVector(g.texCoord(0), g.constant(0)))
  g.output('roughness', g.constant(0.3))
  const program = decalProgramOf({ graph: g, blend: 'normal' }) as DecalProgram
  assert.match(
    program.wgsl,
    /let uv=p\.unit\.xy;\s*ctx\.uvs=array<vec2f,8>\(uv,uv,uv,uv,uv,uv,uv,uv\);/,
  )
  assert.deepEqual(program.writes, {
    base: true,
    metal: false,
    normal: false,
    rough: true,
    emissive: false,
  })
  assert.deepEqual(decalMasks(program.writes), [7, 8])
  // A premultiplied decal writes no normal, a plain one its colour alone.
  g.output('normal', g.constant(0, 0, 1))
  const composite = decalProgramOf({ graph: g, blend: 'alphaComposite' }) as DecalProgram
  assert.equal(composite.writes.normal, false)
  assert.equal((decalProgramOf({ blend: 'normal' }) as DecalProgram).writes.base, true)
  assert.deepEqual(decalMasks((decalProgramOf({ blend: 'normal' }) as DecalProgram).writes), [7, 0])
})

/** `dst` under the blend state `state` of the source `src`, for the factors the decal pass
 *  takes. */
function blended(state: GPUBlendState, src: number[], dst: number[]) {
  const factor = (name: GPUBlendFactor | undefined) =>
    name === 'one' ? 1 : name === 'src-alpha' ? src[3] : name === 'zero' ? 0 : NaN
  return dst.map((d, lane) => {
    const c = lane < 3 ? state.color : state.alpha
    return src[lane] * factor(c.srcFactor) + d * factor(c.dstFactor)
  })
}

test('faded then laid, a decal mixes each output it writes with the surface’s by its opacity', () => {
  const program = decalProgramOf({ blend: 'normal' }) as DecalProgram
  const [fade] = decalTargets(program, 'fade'),
    [lay, normal] = decalTargets(program, 'lay')
  const run = plainRun(false, GIVEN, INSIDE)
  const surface = [0.2, 0.4, 0.6, 0.9]
  const faded = blended(fade.blend!, run.decalFade([0, 0, 0, 1]).base, surface)
  const after = blended(lay.blend!, run.decalLay([0, 0, 0, 1]).base, faded)
  // The colour a quarter of the way to the decal's; the metalness, which a plain decal does not
  // write, kept by its mask.
  const expected = [0.2 * 0.75 + 0.25, 0.4 * 0.75 + 0.125, 0.6 * 0.75]
  after.slice(0, 3).forEach((c, k) => assert.ok(Math.abs(c - expected[k]) < 1e-12, `channel ${k}`))
  assert.deepEqual([fade.writeMask, lay.writeMask, normal.writeMask], [7, 7, 0])
  const [emit] = decalTargets(program, 'emit')
  assert.deepEqual(
    [emit.format, emit.writeMask, emit.blend!.color.dstFactor],
    ['rgba16float', 7, 'one'],
  )
})
