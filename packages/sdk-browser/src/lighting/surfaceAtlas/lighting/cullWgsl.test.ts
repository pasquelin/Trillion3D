// The cull of the lights of a tile: the box it bounds a tile by spans the depth range the pass before wrote, or the imprint's whole depth.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'
import { wgslBufferBindings } from '../../../gpu/core/wgslBindings.fixture.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { CULL_BINDINGS, CULL_ENTRY, cullWgsl } from './cullWgsl.ts'

test("the tile's box spans the depth range of its word where the cull to the tile's depth range is on, the imprint's whole depth, 0 to 1, where it is off", () => {
  const text = wgslSource(cullWgsl(4))
  assert.match(
    text,
    /var depths=vec2f\(0\.0,1\.0\);\s*if\(lgFlag\(FLAG_CULL_TO_TILE_DEPTH_RANGE\)\)\{depths=unpack2x16float\(depthRanges\[tile\]\);\}/,
  )
  assert.match(text, /tileBox\(page,coord,depths\)/)
})

test('the cull computes no depth range of its own: it reads the word of the pass before', () => {
  const text = wgslSource(cullWgsl(4))
  assert.doesNotMatch(text, /atomicM(in|ax)/)
  assert.doesNotMatch(text, /texDepth/)
  assert.match(text, /@binding\(7\) var<storage,read> depthRanges:array<u32>;/)
})

test('the cull gives the tile a light tile for each light it keeps, in the slot of the light’s kind, and records where its lights begin and how many', () => {
  const text = wgslSource(cullWgsl(4))
  assert.match(text, /lightsAt=atomicAdd\(&lightTileCounts\[LT_ALLOCATOR\],wanted\);/)
  // The list of light tiles is never written past its room: the picks that do not fit are given back.
  assert.match(
    text,
    /kept=select\(0u,min\(wanted,room-lightsAt\),lightsAt<room\);\s*if\(kept<wanted\)\{atomicSub\(&lightTileCounts\[LT_ALLOCATOR\],wanted-kept\);\}/,
  )
  assert.match(text, /tilesAt=atomicAdd\(&lightTileCounts\[LT_IMPRINT_TILE_ALLOCATOR\],kept\);/)
  assert.match(text, /atomicAdd\(&lightTileCounts\[givenAt\(lightTileSlot\(kind,rank\)\)\],1u\);/)
  assert.match(text, /imprintTileOffsets\[tile\*IMPRINT_TILE_OFFSET_WORDS\]=tilesAt;/)
  assert.match(text, /imprintTileOffsets\[tile\*IMPRINT_TILE_OFFSET_WORDS\+1u\]=kept;/)
  // The picks are appended by the leading thread alone, which takes the allocators only where the tile keeps a light.
  assert.match(text, /if\(lane==0u\)\{appendTileLights\(tile,kept\);\}/)
  assert.match(
    text,
    /fn appendTileLights\(tile:u32,wanted:u32\)->u32\{\s*var kept=0u;\s*var lightsAt=0u;\s*var tilesAt=0u;\s*if\(wanted>0u\)\{/,
  )
})

test('the cull binds eight storage buffers, the guaranteed limit: the tables, the context, the counters, the tiles’ offsets, the light tiles, the lights, the depth ranges and the bits of the standalone lights', () => {
  const B = CULL_BINDINGS
  assert.deepEqual(wgslBufferBindings(cullWgsl(4)), [
    { binding: 0, type: 'uniform' },
    { binding: B.tables, type: 'read-only-storage' },
    { binding: B.context, type: 'read-only-storage' },
    { binding: B.counts, type: 'storage' },
    { binding: B.imprintTileOffsets, type: 'storage' },
    { binding: B.culled, type: 'storage' },
    { binding: B.lights, type: 'read-only-storage' },
    { binding: B.depthRanges, type: 'read-only-storage' },
    { binding: B.standalone, type: 'read-only-storage' },
  ])
})

test('the cull makes a round of its reduction for each light the tile keeps, and one more where it keeps fewer than the most: the same picks, the heaviest first', () => {
  const most = 4
  for (const count of [0, 1, 3, 4, 9]) {
    // Every light reaches the tile, keyed by its rank: the heaviest the last. The thread run is the first, which holds the lightest.
    const keys = Array.from({ length: count }, (_, rank) => 100 + rank)
    const heaviest = [...keys].sort((a, b) => b - a)
    const turns: number[] = []
    const tilePicks: number[] = []
    let kept = -1
    const { cullLights } = shaderRun<{
      cullLights: (group: number[], n: number[], lane: number) => void
    }>(cullWgsl(most), [CULL_ENTRY], {
      ctxListed: () => 1,
      ctxTile: () => 0,
      lgFlag: () => false,
      tileBox: () => ({}),
      directLights: { count, items: keys.map(() => ({})) },
      tileLightWeight: () => 1,
      lightKey: (_weight: number, rank: number) => keys[rank],
      standaloneLight: () => false,
      // The workgroup's greatest head each round, over all its threads: the heaviest key not picked yet, none once all are.
      groupMax: (_lane: number, _mine: number, turn: number) => {
        turns.push(turn)
        return heaviest[turns.length - 1] ?? 0
      },
      tilePicks,
      appendTileLights: (_tile: number, wanted: number) => {
        kept = wanted
      },
    })
    cullLights([0, 0, 0], [1, 1, 1], 0)
    assert.equal(kept, Math.min(count, most), `${count} lights`)
    assert.deepEqual(tilePicks.slice(0, kept), heaviest.slice(0, most))
    assert.equal(turns.length, Math.min(count + 1, most), `${count} lights: the rounds`)
    // Each round takes the half of the reduction's memory the round before did not.
    assert.deepEqual(
      turns,
      turns.map((_, k) => k & 1),
    )
  }
})

test('the cull keeps a thread’s keys in descending order, its none last, so that a round that picks none is the last that picks any', () => {
  const { keepKey } = shaderRun<{
    keepKey: (best: { get: () => number[]; set: (v: number[]) => void }, key: number) => void
  }>(cullWgsl(8), ['keepKey'], {})
  const random = lcgRandom(1527)
  for (let trial = 0; trial < 50; trial++) {
    let best = new Array<number>(8).fill(0)
    const ref = { get: () => best, set: (v: number[]) => void (best = v) }
    const kept: number[] = []
    for (let i = 0; i < trial % 13; i++) {
      const key = Math.floor(random() * 4096) + 1
      keepKey(ref, key)
      kept.push(key)
    }
    const expected = [...kept].sort((a, b) => b - a).slice(0, 8)
    assert.deepEqual(best, [...expected, ...new Array<number>(8 - expected.length).fill(0)])
  }
})

test('the cull’s reduction alternates the halves of its memory and reads its greatest through the workgroup’s uniform load, no barrier after it, and stops at a round that picks none', () => {
  const text = wgslSource(cullWgsl(4))
  assert.match(text, /var<workgroup> reduction:array<u32,128>;/)
  assert.match(text, /let at=lane\+turn\*64u;/)
  assert.match(text, /return workgroupUniformLoad\(&reduction\[turn\*64u\]\);\s*\}/)
  assert.match(text, /let picked=groupMax\(lane,mine,k&1u\);/)
  assert.match(text, /if\(picked==0u\)\{break;\}/)
})
