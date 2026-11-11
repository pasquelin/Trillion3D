// The path tracer's hit record, packed and read back from the shipped text; a copy's words beside
// it, past every path's record, written and read for a hit of a copy alone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import {
  PT_HIT_KIND,
  PT_HIT_LOAD_WGSL,
  PT_HIT_STORE_WGSL,
  PT_HIT_WGSL,
  PT_HIT_BYTES,
  PT_HIT_WORDS,
} from './hitRecordWgsl.ts'
import { shadeHitProgram } from './shadeHitWgsl.ts'
import { ptTraceProgram } from './traceProgram.ts'

type V = number[]
interface Hit {
  kind: number
  position: V
  distance: number
  geoNormal: V
  normal: V
  uv: V
  edge1: V
  edge2: V
  colour: V
  uvEdge1: V
  uvEdge2: V
  bary: V
  material: number
  flags: number
  classKey: number
  front: boolean
  attributed: boolean
  random: number
  fadeOut: number
}

const snorm = (x: number) => Math.round(Math.max(-1, Math.min(1, x)) * 32767) & 0xffff
const unsnorm = (h: number) => Math.max(((h << 16) >> 16) / 32767, -1)
/** The built-ins the record packs its normals and colour by. */
const PACKING = {
  pack2x16snorm: ([a, b]: V) => (snorm(a!) | (snorm(b!) << 16)) >>> 0,
  unpack2x16snorm: (w: number) => [unsnorm(w & 0xffff), unsnorm(w >>> 16)],
  pack2x16unorm: ([a, b]: V) => (Math.round(a! * 65535) | (Math.round(b! * 65535) << 16)) >>> 0,
  unpack2x16unorm: (w: number) => [(w & 0xffff) / 65535, (w >>> 16) / 65535],
  pack4x8unorm: (v: V) => v.reduce((w, x, k) => (w | (Math.round(x * 255) << (8 * k))) >>> 0, 0),
  unpack4x8unorm: (w: number) => [0, 8, 16, 24].map((s) => ((w >>> s) & 255) / 255),
}
const run = () =>
  shaderRun<{
    ptPackHit: (h: Hit) => number[][]
    ptUnpackHit: (a: number[][]) => Hit
  }>(PT_HIT_WGSL, ['ptPackHit', 'ptUnpackHit'], PACKING)

const surface: Hit = {
  kind: PT_HIT_KIND.surface,
  position: [1, 2, 3],
  distance: 4.5,
  geoNormal: [0, 0, 1],
  normal: [0, 0, 1],
  uv: [0.25, 0.75],
  edge1: [1, 0, 0],
  edge2: [0, 1, 0],
  colour: [1, 0.5, 0, 1],
  uvEdge1: [0.5, 0],
  uvEdge2: [0, 0.5],
  bary: [0.25, 0.5],
  material: 7,
  flags: 0x1234,
  classKey: 0x2a5,
  front: true,
  attributed: true,
  random: 0.375,
  fadeOut: 0.625,
}

test('a hit survives its record', () => {
  const hit = surface
  const words = run().ptPackHit(hit)
  assert.equal(words.length * 4, PT_HIT_WORDS)
  const back = run().ptUnpackHit(words)
  assert.deepEqual(
    [back.kind, back.material, back.flags, back.classKey, back.front, back.attributed],
    [PT_HIT_KIND.surface, 7, 0x1234, 0x2a5, true, true],
  )
  assert.deepEqual(
    [back.position, back.distance, back.uv, back.bary, back.random, back.fadeOut],
    [hit.position, hit.distance, hit.uv, hit.bary, 0, 0],
  )
  assert.deepEqual(
    [back.edge1, back.edge2, back.uvEdge1, back.uvEdge2],
    [hit.edge1, hit.edge2, hit.uvEdge1, hit.uvEdge2],
  )
  assert.ok(Math.abs(back.colour[1]! - 0.5) < 0.005)
})

test('an escaped ray and one that traced nothing keep their kind apart from the surface bits', () => {
  for (const kind of [PT_HIT_KIND.escaped, PT_HIT_KIND.ended]) {
    const back = run().ptUnpackHit(
      run().ptPackHit({ ...surface, kind, front: false, attributed: false, classKey: 5 }),
    )
    assert.deepEqual(
      [back.kind, back.front, back.attributed, back.classKey],
      [kind, false, false, 5],
    )
  }
})

/** The hits' buffer of `paths` paths, and its record store and loads run over it. */
function hitsOf(paths: number) {
  const ptHits = Array.from({ length: (paths * PT_HIT_BYTES) / 16 }, () => [0, 0, 0, 0])
  const scope = { ...PACKING, ptHits, ptView: { counts: [0, paths, 0, 0] } }
  const store = shaderRun<{ ptStoreHit: (index: number, h: Hit) => void }>(
    wgslModule(PT_HIT_STORE_WGSL),
    ['ptStoreHit'],
    scope,
  )
  const load = shaderRun<{
    ptLoadHead: (index: number) => number[]
    ptLoadHit: (index: number) => Hit
    ptLoadCopy: (index: number, head: number[]) => number[]
  }>(wgslModule(PT_HIT_LOAD_WGSL), ['ptLoadHead', 'ptLoadHit', 'ptLoadCopy'], scope)
  return { ptHits, store, load }
}

test('a copy’s words ride past every path’s record, a vec4u a path, and a hit of no copy writes none', () => {
  const paths = 3
  const { ptHits, store, load } = hitsOf(paths)
  assert.equal(ptHits.length, paths * (PT_HIT_WORDS / 4 + 1))
  // A word past the records stands where a hit of no copy is written.
  ptHits[paths * 6] = [9, 9, 9, 9]
  store.ptStoreHit(0, { ...surface, random: 0, fadeOut: 0 })
  store.ptStoreHit(1, { ...surface, random: 0.375, fadeOut: 0.625 })
  store.ptStoreHit(2, { ...surface, random: 0.125, fadeOut: 0 })
  const copyOf = (index: number) => load.ptLoadCopy(index, load.ptLoadHead(index))
  assert.deepEqual(copyOf(1), [0.375, 0.625])
  assert.deepEqual(copyOf(2), [0.125, 0], 'the last path’s words within the buffer')
  assert.deepEqual(copyOf(0), [0, 0])
  assert.deepEqual(ptHits[paths * 6], [9, 9, 9, 9], 'a hit of no copy writes no word of its own')
  assert.equal(load.ptLoadHit(1).classKey, surface.classKey)
  // A hit of no copy written over one of a copy reads none, its stale words left alone.
  store.ptStoreHit(1, { ...surface, random: 0, fadeOut: 0 })
  assert.deepEqual(copyOf(1), [0, 0])
})

test('the trace measures a copy from the scene trace’s copy words; a shade whose graph reads them loads them, any other reads no word more', () => {
  assert.match(
    ptTraceProgram(),
    /let copy=stCopyOf\(hit\.placement\);\s*h\.random=copy\.x;\s*h\.fadeOut=copy\.y;/,
  )
  const graph = material.graph('surface')
  graph.output('baseColor', graph.multiply(graph.constant(1, 1, 1), graph.perInstanceRandom()))
  graph.output('roughness', graph.perInstanceFadeAmount())
  const copies = programOf({ graph })
  assert.ok(isProgram(copies))
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 1, 1))
  const other = programOf({ graph: plain })
  assert.ok(isProgram(other))
  const reading = shadeHitProgram(copies.compiled)
  assert.match(
    reading,
    /var h=ptLoadHit\(index\);\s*let copy=ptLoadCopy\(index,head\);\s*h\.random=copy\.x;\s*h\.fadeOut=copy\.y;/,
  )
  // The graph's context takes the hit's values themselves, no stand-in record (`instanceContext`).
  assert.match(reading, /mgPixel\.instanceRandom=h\.random;mgPixel\.instanceFadeOut=h\.fadeOut;/)
  for (const none of [shadeHitProgram(other.compiled), shadeHitProgram()])
    assert.doesNotMatch(wgslSource(none), /ptLoadCopy\(index,head\)/)
})
