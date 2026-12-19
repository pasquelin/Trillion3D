// #831: a draw that holds no cutout row (`FLAG_MASK`) draws `vis_hiz_fs` with `MASKED` false, which
// neither reads the cutout's footprint nor its map. The shipped stages run in `shaderRun` over the
// quantized pages of `pointHeader.fixture.ts`, far from the origin — every row kind, plus a
// double-sided opaque copy of each cutout row on its very triangles, so equal depths meet across
// slots and, between rows of one geometry, within a slot. A model raster draws the slots in their
// order and their rows in theirs, each fragment taking the visibility write (`visWriteWgsl`) — the
// stage of a device with the 64-bit atomic maximum, its pair (identifier, depth key) a pixel —: with the
// cut stage on every slot, then with the opaque stage on each slot that holds no cutout row, the
// visibility buffer holds the same bits. The stage of a device without it writes its identifier and
// depth key out, and the same footprint and test are its MASKED part.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { functionsOf } from '../../materials/texture/shaderRule.fixture.ts'
import type { Fn } from './triangleScene.fixture.ts'
import { matrixWindingCw } from '../../../../math/src/matrix/orientation.ts'
import { signedArea } from '../../../../../bench/oracles/browser/cpu-image/projection.ts'
import { visShader, visXrayShader } from './visWgsl.ts'
import { VIS_SHADER } from './visShader.fixture.ts'
import { visVoxelShader } from './visVoxelWgsl.ts'
import * as F from '../types.ts'
import { cameraViewProj, pages, stages, VIS_VS_NAMES, VIS_VS_SCOPE } from './pointHeader.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** The raster's module on a device with the 64-bit atomic maximum: the one the model raster runs. */
const WIDE_SHADER = visShader({ wide: true })

test("the cutout footprint and test are the MASKED part of the stages' one cut alone", () => {
  for (const code of [WIDE_SHADER, VIS_SHADER]) {
    const stage = functionsOf(code, ['visCut']).replace(/\s+/g, '')
    const footprint = 'if(MASKED){gx=dpdx(in.tc.xy);gy=dpdy(in.tc.xy);}'
    const keep =
      'if(MASKED&&!maskKeep(page,in.tc.xy,in.tc.z,gx,gy)){returnVisCut(false,gx,gy,slope);}'
    // The plane's depth step a pixel, every row's: a coplanar layer's key adds a share of it (`visLayerKey`).
    const slope = 'letslope=max(abs(dpdx(in.position.z)),abs(dpdy(in.position.z)));'
    assert.ok(stage.includes(footprint) && stage.includes(keep) && stage.includes(slope))
    const unmasked = stage.replace(footprint, '').replace(keep, '').replace(slope, '')
    assert.ok(!unmasked.includes('dpdx') && !unmasked.includes('maskKeep'))
  }
})

type Row = Record<string, unknown> & { flags: number; indexCount: number; world: Mat }
/** Pages of up to twelve triangles, each cutout row followed by its opaque double-sided copy. */
const table: Row[] = (pages as Row[])
  .filter((page) => page.indexCount <= 36)
  .flatMap((page) =>
    page.flags & F.FLAG_MASK
      ? [
          page,
          {
            ...page,
            flags: (page.flags & ~(F.FLAG_MASK | F.FLAG_LINE)) | F.FLAG_DOUBLE,
            material: { sprite: [0, 0], lineWidth: 0 },
          },
        ]
      : [page],
  )
  .map((page, row) => ({
    ...page,
    packedBase: row << 8,
    depthBias: 0,
    material: { ...(page.material as object), cut: 0.5, opacity: 1, dash: [0, 0], mapIndex: 0 },
  }))
/** The row's slot of layer 0: back, none or front culled, as `visBin` ranks them. */
const binOf = (row: Row) =>
  row.flags & F.FLAG_DOUBLE
    ? 1
    : !!(row.flags & F.FLAG_BACK) !== matrixWindingCw(row.world.m)
      ? 2
      : 0

const uni = { viewProj: cameraViewProj(1), viewport: [1280, 720] }
Object.assign(uni, { pixelRatio: 1, indirect: 0, drawSlot: 0, clipPlane: [0, 0, 0, 0] })
/** The visibility buffer the stages write: a pair a pixel, its identifier then its depth key, the 64-bit
 *  word whose maximum `atomicStoreMax` takes (the depth in the high half). */
const PIXELS = 1280 * 720
const ids = new Uint32Array(PIXELS),
  keys = new Uint32Array(PIXELS)
const work = new Proxy({} as Record<string, number[]>, {
  get: (_, at) => [ids[Number(at)], keys[Number(at)]],
  set: (_, at, pair: number[]) => ((ids[Number(at)] = pair[0]), (keys[Number(at)] = pair[1]), true),
})
const atomicStoreMax = (
  pointer: { get: () => number[]; set: (pair: number[]) => void },
  pair: number[],
) => {
  const held = pointer.get()
  if (pair[1] > held[1] || (pair[1] === held[1] && pair[0] > held[0])) pointer.set(pair)
}
const scope = {
  ...{ uni, instances: [], slotOffsets: [0], pages: table, work, atomicStoreMax, ...VIS_VS_SCOPE },
  // A lone fragment, no quad beside it: every derivative is nought, of its footprint as of its depth.
  ...{ dpdx: (v: unknown) => (Array.isArray(v) ? v.map(() => 0) : 0) },
  ...{ dpdy: (v: unknown) => (Array.isArray(v) ? v.map(() => 0) : 0) },
  // A checker of alpha 0 and 1 over the UV: half of a mapped cutout row's pixels are cut.
  maskAlpha: (_map: number, uv: number[]) => (Math.floor(uv[0] * 6) + Math.floor(uv[1] * 6)) % 2,
}
const names = VIS_VS_NAMES.concat(['maskKeep', 'visKey', 'visLayerKey', 'vis_hiz_fs'])
/** The stage with its mask test (`MASKED`) or with it compiled out, the opaque twins' (`VIS_UNMASKED`). */
const stageOf = (masked: boolean) => stages(WIDE_SHADER, names, { ...scope, MASKED: masked })
const cutStage = stageOf(true),
  opaqueStage = stageOf(false)
type Corner = { position: number[]; id: number; instance: number; tc: number[] }
const corners = table.map((row, at) =>
  Array.from({ length: row.indexCount }, (_, v) => cutStage.vis_vs(v, at) as Corner),
)

const [W, H] = [96, 54]
/** The visibility buffer of every slot, each drawn with the cut stage or, `opaqueSlots`, with the
 *  opaque one when it holds no cutout row. */
function raster(opaqueSlots: boolean) {
  ids.fill(0)
  keys.fill(0)
  const seen = { ties: 0, discards: 0, opaque: 0, written: 0 }
  {
    for (const bin of [0, 1, 2]) {
      const rows = table.flatMap((row, at) => (binOf(row) === bin ? [at] : []))
      const opaque = opaqueSlots && rows.every((at) => !(table[at].flags & F.FLAG_MASK))
      const stage = opaque ? opaqueStage : cutStage
      for (const at of rows)
        for (let t = 0; t * 3 < table[at].indexCount; t++) {
          const v = corners[at].slice(t * 3, t * 3 + 3)
          if (v.some(({ position: [, , z, w] }) => !(w > 0) || z < 0 || z > w)) continue
          const ndc = v.map(({ position: [x, y, z, w] }) => ({ x: x / w, y: y / w, z: z / w, w }))
          const area = signedArea(ndc[0], ndc[1], ndc[2])
          if (!area || (bin === 0 && area < 0) || (bin === 2 && area > 0)) continue
          for (let j = 0; j < H; j++)
            for (let i = 0; i < W; i++) {
              const p = { x: ((i + 0.5) / W) * 2 - 1, y: 1 - ((j + 0.5) / H) * 2 }
              const b = [
                signedArea(ndc[1], ndc[2], p),
                signedArea(ndc[2], ndc[0], p),
                signedArea(ndc[0], ndc[1], p),
              ]
              const w = b.map((e) => e / area)
              if (w.some((x) => x < 0)) continue
              const z = Math.fround(w[0] * ndc[0].z + w[1] * ndc[1].z + w[2] * ndc[2].z)
              const q = w.map((x, k) => x / ndc[k].w),
                sum = q[0] + q[1] + q[2]
              const tc = [0, 1, 2].map((c) =>
                Math.fround((q[0] * v[0].tc[c] + q[1] * v[1].tc[c] + q[2] * v[2].tc[c]) / sum),
              )
              const input = { ...v[0], position: [i + 0.5, j + 0.5, z, 1], tc }
              const pixel = j * 1280 + i
              if (opaque) seen.opaque++
              if (table[at].flags & F.FLAG_MASK) {
                const keep = (cutStage.maskKeep as Fn)(table[at], tc, tc[2], [0, 0], [0, 0])
                if (!keep) seen.discards++
              }
              // A fragment at the key of a pixel another one holds: a tie the maximum settles by
              // identifier.
              const key = (stage.visKey as Fn)(z, 0)
              if (keys[pixel] === key && ids[pixel] !== 0) seen.ties++
              const named = ids[pixel]
              ;(stage.vis_hiz_fs as Fn)(input)
              if (ids[pixel] !== named) seen.written++
            }
        }
    }
  }
  const image = new Uint32Array(2 * PIXELS)
  image.set(keys)
  image.set(ids, PIXELS)
  return { image, seen }
}

test('the opaque stage on slots without a cutout row writes the same visibility buffer', () => {
  const cut = raster(false),
    opaque = raster(true)
  assert.deepStrictEqual(opaque.image, cut.image)
  assert.equal(cut.seen.opaque, 0)
  // The scene exercises what the proof is about: opaque slots, cutouts, ties, overdraw.
  assert.ok(opaque.seen.opaque > 1000, `${opaque.seen.opaque} opaque fragments`)
  assert.ok(cut.seen.discards > 100, `${cut.seen.discards} cut fragments`)
  assert.ok(cut.seen.ties > 100, `${cut.seen.ties} ties`)
  assert.equal(opaque.seen.written, cut.seen.written)
  assert.ok(cut.seen.written > 1000, `${cut.seen.written} identifier writes`)
  // The rows cover the frame, not one corner: a tenth of the model pixels hold an identifier.
  const named = cut.image.subarray(PIXELS).filter((id) => id !== 0).length
  assert.ok(named > (W * H) / 10, `${named} pixels named`)
})

/** The stages of a module made to cut at the view's plane by pixel (`clipping`), or the plain one,
 *  over the same rows, the camera the identity (a position is its world) and the view's plane
 *  `plane`. */
const clippedStage = (plane: number[], plain = false) => {
  const clipped = {
    ...uni,
    viewProj: new Mat(Array.from(IDENTITY_MATRIX4)),
    clipPlane: plane,
  }
  return stages(visShader({ clipping: plain ? undefined : 'pixel', wide: true }), names, {
    ...{ ...scope, uni: clipped },
    ...{ MASKED: false },
  })
}

test('the vertex stage writes the distance of each vertex to the view’s plane, none for a view without', () => {
  const normal = [0.6, 0, 0.8]
  const positions = (stage: ReturnType<typeof clippedStage>) =>
    table.flatMap((row, at) =>
      // A line or a sprite moves its corner on the screen: its distance is its vertex's.
      row.flags & (F.FLAG_LINE | F.FLAG_SPRITE)
        ? []
        : Array.from(
            { length: row.indexCount },
            (_, v) => stage.vis_vs(v, at) as Corner & { clip: number },
          ),
    )
  const dots = positions(clippedStage([0, 0, 0, 0])).map(
    ({ position: [x, y, z] }) => normal[0] * x + normal[1] * y + normal[2] * z,
  )
  const median = [...dots].sort((a, b) => a - b)[dots.length >> 1]
  let behind = 0
  for (const corner of positions(clippedStage([...normal, -median]))) {
    const [x, y, z] = corner.position,
      expected = normal[0] * x + normal[1] * y + normal[2] * z - median
    assert.ok(Math.abs(corner.clip - expected) <= 1e-6 * (1 + Math.abs(expected)))
    if (corner.clip < 0) behind++
  }
  assert.ok(behind > 20 && behind < dots.length - 20, `${behind} of ${dots.length} behind`)
  for (const corner of positions(clippedStage([0, 0, 0, 0]))) assert.equal(corner.clip, 0)
  // The module a view without a plane draws with writes no distance at all.
  for (const corner of positions(clippedStage([...normal, -median], true)))
    assert.equal(corner.clip, undefined)
})

test('a device without clip distances leaves the pixel behind the plane, one pixel centre kept where the distance is zero', () => {
  const stage = clippedStage([0, 0, 0, 0]),
    corner = { ...corners[0][0], position: [10.5, 10.5, 0.5, 1] }
  const written = (clip: number) => {
    ids.fill(0)
    keys.fill(0)
    ;(stage.vis_hiz_fs as Fn)({ ...corner, clip })
    return keys.some((word) => word !== 0)
  }
  assert.equal(written(-0.001), false, 'behind the plane')
  assert.equal(written(0), true, 'on it')
  assert.equal(written(5), true, 'in front of it')
})

test('a device that has clip distances compiles the builtin, one that has none tests the distance in the fragment stage, a view without a plane draws with a module that holds neither', () => {
  const native = visShader({ clipping: 'distance', wide: true }),
    pixel = visShader({ clipping: 'pixel', wide: true })
  assert.ok(native.includes('enable clip_distances;'))
  assert.ok(
    native.indexOf('enable clip_distances;') < native.indexOf('struct VSOut'),
    'a directive first',
  )
  assert.ok(native.includes('@builtin(clip_distances) clipDistances:array<f32,1>'))
  assert.ok(native.includes('fn vis_vs(') && native.includes('->VSOutClipped{'))
  assert.ok(native.includes('VSOutWithClip(out,planeDistance(uni.clipPlane,world.xyz))'))
  assert.ok(
    !native.includes('in.clip<0.0') && !native.includes('clip:f32'),
    'the fragment stage tests none',
  )
  assert.ok(!native.includes('VSOutClipped(') || native.includes('struct VSOutClipped'))
  assert.ok(
    pixel.includes('@location(3) clip:f32,') &&
      pixel.includes('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}') &&
      !pixel.includes('clip_distances'),
  )
  // The derivatives the cutout reads come before the pixel may leave: the quad still runs.
  assert.ok(
    pixel.indexOf('dpdx(in.tc.xy)') <
      pixel.indexOf('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}'),
  )
  // A device without the 64-bit word discards the pixel the cut leaves instead: its stages return an output.
  const left = visShader({ clipping: 'pixel' })
  assert.ok(left.includes('let cut=visCut(in);if(!cut.kept){return visLeft();}'))
  assert.ok(left.includes('if(!visCut(in).kept){return visLeftId();}'))
  assert.ok(
    left.indexOf('dpdx(in.tc.xy)') <
      left.indexOf('if(in.clip<0.0){return VisCut(false,gx,gy,slope);}'),
  )
  assert.ok(visXrayShader('pixel').includes('if(in.clip<0.0){discard;}'))
  assert.ok(
    !visXrayShader('distance').includes('in.clip<0.0') &&
      visXrayShader('distance').includes('enable clip_distances;'),
  )
  // The module of a view without a plane: no distance, no test, no plane read, none of the struct.
  for (const plain of [VIS_SHADER, visXrayShader()])
    for (const code of ['clip_distances', 'VSOutClipped', 'in.clip', 'out.clip', 'uni.clipPlane'])
      assert.ok(!plain.includes(code), `${code} is not in the module without a plane`)
})

test('a voxel hit behind the view’s plane is none: the plane is read in the brick’s cells, where the ray is', () => {
  const code = visVoxelShader('pixel', undefined, true)
  assert.ok(code.includes('out.plane=transpose(cells)*uni.clipPlane;'))
  assert.ok(
    code.includes('let cells=page.world*voxelCarry(page,brick)*voxelCells(page,brick);') &&
      code.includes('let m=uni.viewProj*cells;'),
    'the matrix the ray is drawn by is the one the plane is read by, the brick’s cells carried',
  )
  // The module of a view without a plane holds none of it.
  for (const text of ['uni.clipPlane', 'in.plane', 'out.plane'])
    assert.ok(!visVoxelShader().includes(text), `${text} is not in the plain voxel module`)
  const stage = code.slice(code.indexOf('@fragment')),
    cut = 'if(planeDistance(in.plane,in.start+in.dir*hit.t)<0.0){return;}'
  assert.ok(
    stage.indexOf('hit.found') < stage.indexOf(cut) &&
      stage.indexOf(cut) < stage.indexOf('visKey('),
  )
})
