// The meshes' fields stage of the reflections reads its pixel's depth as the device depth it is (`meshesWgsl.ts`, the shipped program run in
// JavaScript by `shaderRun`, with the grid's scatter it reads the lists of, `cullWgsl.ts`): the cell a ray's meshes come from is the one its
// pixel's depth along the view falls in, the slice the scatter fills for that pixel's column — where the device depth taken for centimetres put
// every pixel of a perspective in the slice at the near plane, which no scatter fills, so that the stage met no mesh and handed every ray to the
// scene stage past the trace distance: a mirror showed the room's background where the back wall's foot stood within it (#1598). The first
// compaction leaves out the pixels past the farthest a mesh is traced at, which it never did.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { MESH_GRID_SCATTER_WGSL } from '../../../lighting/rays/meshTrace/cullWgsl.ts'
import {
  floatOf,
  BAND,
  BIAS,
  MESHES_PROGRAM,
  MSDF,
  NEAR,
  bitsOf,
  meshRayRun,
  toward,
  type MeshRay,
} from './meshesRun.fixture.ts'

/** The grid of a 4160 × 2304 view (cells of 64 pixels, 22 slices, the default law), as the scatter and the stage read it, its slices on. */
const GRID = {
  grid: [65, 36, 22, 6],
  zParams: [0.01, 1, 4, 0],
  counts: [0, 0, 0, 1],
  limits: [0, 0, 6, 0],
}
const PERSPECTIVE = { ...MSDF, ...GRID }
/** An orthographic view over 100 m from the near plane: its device depth falls from 1 at the near plane, linearly. */
const ORTHOGRAPHIC = { ...MSDF, ...GRID, depth: [100, NEAR, 0, 0] }
const orthographicDevice = (metres: number) => 1 - (metres - NEAR) / 100

/** The pixel (200, 130), in the grid's cell (3, 2). */
const PIXEL = [200, 130] as const
const CELL_XY = 2 * 65 + 3
const sliceOf = (cell: number) => Math.floor(cell / (65 * 36))

/** The slices the scatter lists a mesh in for the column of `PIXEL`, its pixels from `near` to `far` (device depths), a mesh reaching all
 *  of them (`msdfSliceSpan`). */
function scattered(msdf: object, near: number, far: number) {
  const run = shaderRun<{
    msdfSliceSpan: (pixel: number[], viewZ: number, reach: number) => number[]
  }>(MESH_GRID_SCATTER_WGSL, ['msdfSliceSpan'], {
    msdf,
    hizLevelCount: () => 12,
    hizCellNearest: () => near,
    hizCellCullFarthest: () => far,
  })
  return run.msdfSliceSpan([PIXEL[0] >> 6, PIXEL[1] >> 6], 0, 1e9)
}

test('a pixel 7.5 m along a perspective view reads the cell of its depth’s slice, the one the scatter fills for its column (kills: the device depth read as centimetres, the near plane’s slice, empty)', () => {
  const { cell } = meshRayRun({
    R: toward(30),
    field: BAND,
    meets: Infinity,
    texel: PIXEL,
    z: NEAR / 7.5,
    msdf: PERSPECTIVE,
  })
  // log2(7.5 + 1) · 4 = 12.35: the twelfth slice, 7 m to 8.5 m.
  assert.equal(cell, 12 * 65 * 36 + CELL_XY)
  const [first, last] = scattered(PERSPECTIVE, NEAR / 7.4, NEAR / 7.6)
  assert.ok(
    first! <= sliceOf(cell) && sliceOf(cell) <= last!,
    `slice ${sliceOf(cell)} in ${first}..${last}`,
  )
})

test('under an orthographic view the cell and the band follow the pixel’s depth 30 m along it, and its distance from the eye (kills: the device depth read as centimetres, or as the eye’s distance)', () => {
  const { cell, reach } = meshRayRun({
    R: toward(30),
    field: BAND,
    meets: Infinity,
    texel: PIXEL,
    z: orthographicDevice(30),
    msdf: ORTHOGRAPHIC,
    view: { camera: [0, 0, 1, 0], display: [0, 0, 0, 30] },
  })
  // log2(30 + 1) · 4 = 19.8.
  assert.equal(cell, 19 * 65 * 36 + CELL_XY)
  const [first, last] = scattered(ORTHOGRAPHIC, orthographicDevice(29.5), orthographicDevice(30.5))
  assert.ok(
    first! <= sliceOf(cell) && sliceOf(cell) <= last!,
    `slice ${sliceOf(cell)} in ${first}..${last}`,
  )
  // 30 m from the eye the field's half voxel is 2 / 140 of it, 43 cm: four of them over the plane at 30°, 3.43 m, where the device depth
  // taken for the eye's distance, 0.70 m, gave the finest clipmap's and a band under the trace distance.
  const band = (4 * (2 / 140) * 30) / 0.5
  assert.ok(Math.abs(reach - 100 * band) < 1e-3 * 100 * band, `the reach ${reach}`)
})

test('the first compaction lists the rays of the pixels nearer than the farthest a mesh is traced at, 40 m, whose screen miss stayed within the trace distance (kills: the device depth compared as centimetres)', () => {
  const rays: [metres: number, missed: number][] = [
    [10, 0.5],
    [39, 0.5],
    [41, 0.5],
    [10, 2],
  ]
  const listed: boolean[] = []
  const run = shaderRun<{
    compactReflectionMeshes: (id: number[], groups: number[], lane: number) => void
  }>(MESHES_PROGRAM, ['compactReflectionMeshes'], {
    flatIndex: (id: number[]) => id[0],
    workgroupBarrier: () => {},
    spCompactBegin: () => {},
    spCompactRank: (wants: boolean) => (listed.push(wants), 0),
    spCompactTotal: () => 0,
    meshRaysOutAppend: () => 0,
    meshRaysOut: { entries: [] },
    meshBase: 0,
    pendingSeen: { count: rays.length, entries: rays.map(([, missed], k) => [k, bitsOf(missed)]) },
    surfaceRays: {},
    textureLoad: (_: unknown, texel: number[]) => [bitsOf(NEAR / rays[texel[0]!]![0]), 0, 0, 0],
    msdf: MSDF,
  })
  for (const k of rays.keys()) run.compactReflectionMeshes([k, 0, 0], [1, 1, 1], 0)
  assert.deepEqual(listed, [true, true, false, false])
})

/** A ray cast 30° off a pane `depth` metres along the view; the meshes of its cell meet it at `meets` centimetres. */
const paneRay = (
  depth: number,
  meets = Infinity,
  layer = 1,
  boxes?: MeshRay['boxes'],
  R: readonly number[] = toward(30),
  farthest = 180,
) =>
  meshRayRun({
    boxes,
    R,
    field: BAND,
    meets,
    texel: PIXEL,
    z: NEAR / depth,
    layer,
    msdf: { ...PERSPECTIVE, distances: [4000, farthest, 0, 0] },
  })
/** The slices the scatter lists a mesh in for the panes of the column of `PIXEL`, from `near` to `far` metres along the view, none where null; the
 *  mesh reaches `reach` centimetres about `centre` along the view (`msdfPaneSpan`). */
function paneSlices(panes: readonly [number, number] | null, centre = 0, reach = 1e9, flag = 3) {
  const at = 1 + 2 * CELL_XY
  const words: Record<number, number> = panes
    ? { [at]: bitsOf(NEAR / panes[0]), [at + 1]: ~bitsOf(NEAR / panes[1]) >>> 0 }
    : {}
  const run = shaderRun<{
    msdfPaneSpan: (pixel: number[], viewZ: number, reach: number) => number[]
  }>(MESH_GRID_SCATTER_WGSL, ['msdfPaneSpan'], {
    msdf: { ...PERSPECTIVE, counts: [0, 0, 0, flag] },
    scatterCount: new Proxy(words, { get: (all, k) => all[Number(k)] ?? 0 }),
  })
  const [first, last] = run.msdfPaneSpan([PIXEL[0] >> 6, PIXEL[1] >> 6], centre, reach)
  return Array.from({ length: Math.max(0, last! - first! + 1) }, (_, k) => first! + k)
}

test('a pane’s ray meets the meshes of its own cell, which the scatter fills for the panes of the column, over the whole trace distance (kills: the cell of the opaque surface behind, which lists nothing about a pane before a deep room)', () => {
  // log2(5 + 1) · 4 = 10.3: the tenth slice.
  const near = paneRay(5, 40)
  assert.equal(sliceOf(near.cell), 10)
  assert.equal(near.cell % (65 * 36), CELL_XY)
  assert.deepEqual(paneSlices([5, 5]), [10])
  assert.ok(Math.abs(near.reach - 180) < 1e-3, `the trace distance: ${near.reach}`)
  assert.equal(near.stores.length, 1, 'the mesh 40 cm on answers')
  // A ray that neared none is the field's from where the screen left it: a landscape before the pane is in no mesh's field.
  const open = paneRay(5)
  assert.equal(open.stores.length, 0)
  assert.ok(Math.abs(floatOf(open.entry[1]!) - 0.02) < 1e-6, `${floatOf(open.entry[1]!)}`)
  // One that passed 5 cm off a mesh goes on past its box, grown by a voxel, and a voxel on: the field holds that mesh thicker, its march widens it, and would stop it there.
  const [x, , z] = toward(30)
  const beside = { centre: [40 * x! + 15, 0, 40 * z!], half: 10 }
  const slot = paneRay(5, Infinity, 1, [beside])
  assert.equal(slot.stores.length, 0)
  const leaves = ((40 * x! + 15 + 10 + 250 / 7) / x! + 250 / 7) / 100 - BIAS
  assert.ok(Math.abs(floatOf(slot.entry[1]!) - leaves) < 1e-3, `${floatOf(slot.entry[1]!)}`)
})

// Mutant: the box of a mesh that holds the ray stands for its field.
test('the mesh that carries the pane, whose box holds the ray’s start, is not one the ray nears: a landscape before the pane is met', () => {
  // A house 4 m wide round the pane, its wall `behind` centimetres back, its volume reaching well before the pane.
  const house = (behind: number, front = Infinity) => ({
    centre: [0, 0, 0],
    half: 200,
    field: (p: readonly number[]) => Math.min(p[2]! + behind, front - p[2]!),
  })
  // The voxel is 36 cm there: the pane stands past it off the wall, or within it and goes off.
  for (const behind of [40, 10]) {
    const ray = paneRay(5, Infinity, 1, [house(behind)])
    assert.ok(
      Math.abs(floatOf(ray.entry[1]!) - 0.02) < 1e-6,
      `${behind}: ${floatOf(ray.entry[1]!)}`,
    )
  }
  // Another part of that mesh the ray comes near of — an overhang 60 cm before the pane — is past it.
  const near = paneRay(5, Infinity, 1, [house(40, 60)])
  assert.ok(Math.abs(floatOf(near.entry[1]!) - 1.8) < 1e-3, `${floatOf(near.entry[1]!)}`)
  // It starts in that mesh's box: its field is read first, and its surface marched from where it came near alone.
  assert.equal(near.begins.length, 1)
  assert.ok(near.begins[0]! > 5 && near.begins[0]! < 60, `${near.begins[0]}`)
})

/** A ray off the pane `degrees` over the horizontal, straight out of it, and a floor whose top runs `under` centimetres below its start. */
const out = (degrees: number) => {
  const a = (degrees * Math.PI) / 180
  return [0, Math.sin(a), Math.cos(a)]
}
const floor = (under: number, field = (p: readonly number[]) => p[1]! + under) => ({
  centre: [0, -under - 2000, 0],
  half: 2000,
  field,
})
const past = (ray: ReturnType<typeof paneRay>, reach: number) =>
  assert.ok(Math.abs(floatOf(ray.entry[1]!) - reach) < 1e-3, `${floatOf(ray.entry[1]!)}`)

// Mutant: a mesh counts only where the ray came nearer to it than it had been.
test('the ray of a door’s foot, half a voxel over a mesh floor it runs along, is taken past it: the field holds that floor thicker', () => {
  // The voxel is 36 cm: at 18 cm the field's march, expanded by half a voxel, stops on the floor under a level ray.
  for (const degrees of [0, -3]) past(paneRay(5, Infinity, 1, [floor(18)], out(degrees)), 1.8)
  // A ray that rises off that floor goes away from it, as off a wall at 87 degrees: the field does not stop it there.
  past(paneRay(5, Infinity, 1, [floor(18)], out(3)), 0.02)
  // The wall behind the pane, 10 cm back, under the same rays: they only go off it.
  const wall = { centre: [0, 0, -210], half: 200 }
  for (const degrees of [0, 3, -3]) past(paneRay(5, Infinity, 1, [wall], out(degrees)), 0.02)
})

// Mutant: a spent budget tells a mesh.
test('over 10 m, a ray along a mesh just past a voxel off it neared none: the field does not hold the mesh that thick', () => {
  // A mesh whose volume holds the ray, its floor 36.5 cm under it: no sample comes within the voxel, 35.7 cm.
  const hall = { ...floor(36.5), centre: [0, 0, 0] }
  past(paneRay(5, Infinity, 1, [hall], out(0), 1100), 0.02)
})

// Mutant: every mesh of the cell marched for its surface, whether or not the ray came near.
test('a pane’s ray marches the surface of the meshes whose box it goes near alone', () => {
  const at = (cm: number, aside: number) => ({ centre: [aside, 0, cm], half: 10 })
  const ray = paneRay(5, 140, 1, [at(60, 90), at(150, 0), at(60, -90)], out(0), 300)
  assert.equal(ray.begins.length, 1, 'one mesh of the three')
  assert.equal(
    ray.fieldReads,
    0,
    'it starts off that box and meets the mesh: no field is read to tell',
  )
})

test('the scatter fills the slices from the nearest pane of a column to the farthest, those a mesh reaches alone, and none for a column without a pane nor an image that traces none', () => {
  // log2(9 + 1) · 4 = 13.3.
  assert.deepEqual(paneSlices([5, 9]), [10, 11, 12, 13])
  assert.deepEqual(paneSlices([5, 9], 900, 20), [13])
  assert.deepEqual(paneSlices([5, 9], 3000, 50), [])
  assert.deepEqual(paneSlices(null), [])
  assert.deepEqual(paneSlices([5, 9], 0, 1e9, 1), [])
})

// Mutant: the noise of the image 0 at every image, a still scatter of the mesh and of the field's thick copy of it.
test('in the last third of the reach a hit answers on some images and not on others, for the history to average', () => {
  const answers = (averaged: boolean, texel: readonly [number, number] = PIXEL) =>
    Array.from(
      { length: 8 },
      (_, turn) =>
        meshRayRun({
          R: toward(30),
          field: BAND,
          meets: 153,
          z: NEAR / 5,
          texel,
          msdf: PERSPECTIVE,
          turn,
          averaged,
        }).stores.length,
    )
  const turned = answers(true)
  assert.ok(turned.includes(0) && turned.includes(1), `${turned}`)
  // Mutant: the draw turns on a layer no history averages — the water's, its denoising off —, where it glitters.
  assert.equal(new Set(answers(false)).size, 1, 'one answer at every image')
  // Mutant: one draw for the whole layer, a seam where the meshes end.
  const beside = Array.from({ length: 8 }, (_, x) => answers(false, [PIXEL[0] + x, PIXEL[1]])[0])
  assert.equal(new Set(beside).size, 2, `shared between neighbours: ${beside}`)
})

test('a pane farther than a mesh is traced at leaves its rays to the field', () => {
  assert.equal(paneRay(39, 40).wanted, true)
  assert.equal(paneRay(41, 40).wanted, false)
})
