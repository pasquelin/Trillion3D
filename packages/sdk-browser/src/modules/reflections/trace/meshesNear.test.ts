// What the meshes' fields stage does with a ray the screen met a surface with (`reflectionScreenMet`; `traceReflectionMeshes`, `meshesWgsl.ts`),
// run in JavaScript by `shaderRun`: it is traced from short of that point by twice the screen's thickness, so that a plate thinner than it is
// met; one whose met point no mesh's box holds — a landscape, a stand-in — goes on as the screen told it, the scene stage then meeting that
// surface or keeping the screen's light; one whose met point a mesh's box holds skimmed past what that mesh's field holds: its miss stands.
// And the screen stage's entry: the met mark in the distance's lowest bit alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { BIAS, bitsOf, floatOf, meshRayRun, THICKNESS, type MeshBox } from './meshesRun.fixture.ts'
import { reflectionTraceShader } from './trace.ts'

/** The ray up and away from the surface at the origin; no band, so it is traced to 1.8 m; its field meets nothing. */
const R = [0, 0.6, 0.8]
const missing = (boxes: readonly MeshBox[], told?: number, met?: boolean) =>
  meshRayRun({ R, field: { fieldVoxel: 0, fieldSlope: 0 }, meets: Infinity, boxes, told, met })
/** A box of half side 10 cm centred `along` centimetres up the ray, moved by `off`. */
const onRay = (along: number, off: readonly number[] = [0, 0, 0]): MeshBox => ({
  centre: R.map((r, k) => r * along + off[k]!),
  half: 10,
})

test("a ray handed on having met a surface is traced through the meshes' fields from the screen's thickness short of it, twice", () => {
  const told = 1
  // Its cell's index stood in for: where the trace begins is the same whatever cell lists the meshes, and the grid's uniform here holds no cells.
  const cellIndex = () => 0
  const met = meshRayRun({
    R,
    field: { fieldVoxel: 0, fieldSlope: 0 },
    meets: 1e9,
    told,
    met: true,
    cellIndex,
  })
  // The eye 10 m below the surface's point, as the stage's stand-ins put it (`view.camera`).
  const eye = Math.hypot(R[0]! * told, R[1]! * told + 10, R[2]! * told)
  const short = 2 * THICKNESS * eye
  assert.ok(Math.abs(met.begin - (told - BIAS - short) * 100) < 1e-3, `begins at ${met.begin} cm`)
  // A ray the screen met nothing with begins where it was told, as before.
  const missed = meshRayRun({
    R,
    field: { fieldVoxel: 0, fieldSlope: 0 },
    meets: 1e9,
    told,
    cellIndex,
  })
  assert.ok(Math.abs(missed.begin - (told - BIAS) * 100) < 1e-3, `begins at ${missed.begin} cm`)
})

test('a ray the screen met a surface with that no listed box holds goes on as the screen told it', () => {
  const { entry } = missing([], 1, true)
  assert.equal(
    entry[1],
    (bitsOf(1) | 1) >>> 0,
    'the met point and its mark, for the scene stage to meet it or keep the screen’s light',
  )
})

test("a ray whose met point a listed box holds, grown by the screen's thickness, skimmed past that mesh: its miss stands", () => {
  // The met point, 100 cm up the ray, 1 cm short of the box's near face, within the twice 0.5 % of its 10.6 m from the eye.
  const { entry } = missing([onRay(100, [0, 0, 11])], 1, true)
  assert.ok(Math.abs(floatOf(entry[1]!) - 1.8) < 1e-6, `handed over at ${floatOf(entry[1]!)} m`)
  assert.equal(entry[1]! & 1, 0, 'the screen’s mark gone with its point')
})

test('a ray the field leaves unanswered, whatever box it went through, is handed on at the trace distance, unmarked', () => {
  const { entry } = missing([onRay(100)])
  assert.ok(Math.abs(floatOf(entry[1]!) - 1.8) < 1e-6, `handed over at ${floatOf(entry[1]!)} m`)
  assert.equal(entry[1]! & 1, 0)
})

test('the screen stage keeps the met mark alone in the distance’s lowest bit', () => {
  const code = reflectionTraceShader(false, false, 'none', WORD_LIGHT_FORMAT)
  assert.ok(code.includes('(bitcast<u32>(b.distance)&~1u)|select(0u,1u,reflectionScreenMet)'))
})
