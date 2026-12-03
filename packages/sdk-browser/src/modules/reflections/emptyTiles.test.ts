// The clear of a clear tile writes no texel its tile already holds empty (`REFLECTION_EMPTY_TILES_WGSL`, `tiles.ts`; the clears of
// `bilateralWgsl.ts`), run in JavaScript by `shaderRun` over images the test lays out: the classification's marks of each tile, the
// resolve and the accumulation writing the resolve tiles, then the shipped clear kernel over each clear tile's threads. After every image
// each pixel of a clear tile inside the viewport holds the zeros the clear of every texel wrote — what the accumulation and the last pass
// read is unchanged —, and a tile that stays clear is written no more. (#1598)
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { REFLECTION_BILATERAL_WGSL } from './bilateralWgsl.ts'
import { REFLECTION_EMPTY_TILES_WGSL } from './tiles.ts'
import { REFLECTION_SIDE } from '../../lighting/reflections/constants.ts'
import { createReflectionGrids, gridBytes } from '../../lighting/reflections/grids.ts'
import { closureClassifyWgsl } from './trace/closureClassify.ts'
import { reflectionTraceShader } from './trace/trace.ts'
import { REFLECTION_TRACE_BINDINGS as B } from '../../lighting/reflections/trace/traceBindings.ts'
import { reached } from '../../lighting/reflections/trace/traceLayouts.fixture.ts'
import { textureBytesOf } from '../../gpu/core/textureBytes.ts'

installGpuGlobals()

const NO_TILE = 0xffffffff
const LANES = REFLECTION_SIDE * REFLECTION_SIDE

/** A 2D texture of words the kernels load and store, a texel by its coordinates (the first word of what is stored), its stores counted. */
function words() {
  const texels = new Map<string, number>()
  const key = (x: number, y: number) => `${x},${y}`
  return {
    stores: 0,
    load: (c: number[]) => [texels.get(key(c[0]!, c[1]!)) ?? 0, 0, 0, 0],
    // A 2D texture's store takes the value third, an array's fourth.
    store(c: number[], layerOrValue: unknown, value?: unknown) {
      this.stores++
      texels.set(key(c[0]!, c[1]!), ((value ?? layerOrValue) as number[])[0]!)
    },
    at: (x: number, y: number) => texels.get(key(x, y)) ?? 0,
    write: (x: number, y: number, word: number) => void texels.set(key(x, y), word),
  }
}

/** A surface of `tiles` resolve tiles across and one down: its resolved pixels, its two histories, the marks of its empty tiles (the
 *  resolved pixels' and each history's), and what its clear writes past them (the opaque target, the front radiance). */
function surface(tiles: number) {
  return {
    tiles,
    resolved: words(),
    history: [words(), words()],
    marks: { resolved: words(), history: [words(), words()] },
    out: words(),
  }
}
type Surface = ReturnType<typeof surface>

type Marks = {
  reflectionTileResolved: (tile: number[]) => void
  reflectionTileCleared: (tile: number[], viewport: number[]) => number
}
type Clear = Record<
  'clearOpaque' | 'clearFront',
  (tile: number[], groups: number[], local: number[]) => void
>

/** An image of the surface at the history's parity `parity`, drawn over `viewport`, the tiles of `traced` resolve tiles. */
interface Image {
  parity: number
  viewport: number[]
  traced: number[]
}

/** What the resolve and the accumulation leave over the pixels of a resolve tile inside the viewport: a value, not the clear's zeros. */
function resolveTile(s: Surface, tile: number, { parity, viewport }: Image) {
  for (
    let x = tile * REFLECTION_SIDE;
    x < Math.min((tile + 1) * REFLECTION_SIDE, viewport[0]!);
    x++
  )
    for (let y = 0; y < REFLECTION_SIDE; y++) {
      s.resolved.write(x, y, 7)
      s.history[parity]!.write(x, y, 7)
    }
}

/** The clear tiles' words the classification lists for `image`, the marks of `s` read and set by the shipped functions, the resolve tiles
 *  written. */
function classify(s: Surface, image: Image) {
  const marks = shaderRun<Marks>(
    wgslModule(REFLECTION_EMPTY_TILES_WGSL),
    ['reflectionTileResolved', 'reflectionTileCleared'],
    {
      reflectionEmptyResolved: s.marks.resolved,
      reflectionEmptyHistory: s.marks.history[image.parity],
    },
  )
  const clears: number[] = []
  for (let tile = 0; tile * REFLECTION_SIDE < image.viewport[0]! && tile < s.tiles; tile++) {
    if (!image.traced.includes(tile)) {
      clears.push((tile | marks.reflectionTileCleared([tile, 0], image.viewport)) >>> 0)
      continue
    }
    marks.reflectionTileResolved([tile, 0])
    resolveTile(s, tile, image)
  }
  return clears
}

/** `image` of `s`, its clear tiles cleared by the shipped `kernel`, each workgroup's threads in turn: the stores it made into the resolved
 *  pixels, the history of the image's parity and the surface's answer. Every pixel of a clear tile inside the viewport is checked empty. */
function draw(s: Surface, image: Image, kernel: keyof Clear = 'clearOpaque') {
  const clears = classify(s, image)
  const history = s.history[image.parity]!
  const before = [s.resolved.stores, history.stores, s.out.stores]
  const run = shaderRun<Clear>(wgslModule(REFLECTION_BILATERAL_WGSL), [kernel], {
    reflectionTileOf: (group: number[]) => clears[group[0]!] ?? NO_TILE,
    reflectionViewport: () => image.viewport,
    surfaceFlagsAt: () => 1,
    // The opaque surface's pixels reflect; the front surface has none here: its clear writes its depth alone, its answer never read.
    surfaceReflects: () => kernel === 'clearOpaque',
    reflectionFrontDepth: () => 0.5,
    reflectingPixelAt: () => ({}),
    bilateralField: () => ({}),
    bilateralBlended: () => ({}),
    frontPack: () => 0,
    resolvedOut: s.resolved,
    historyOut: history,
    reflectionOut: s.out,
    frontOut: s.out,
  })
  for (let at = 0; at < clears.length; at++)
    for (let lane = 0; lane < LANES; lane++)
      run[kernel](
        [at, 0, 0],
        [clears.length, 1, 1],
        [lane % REFLECTION_SIDE, Math.floor(lane / REFLECTION_SIDE), 0],
      )
  for (const word of clears) {
    const tile = word & 0xffff
    for (
      let x = tile * REFLECTION_SIDE;
      x < Math.min((tile + 1) * REFLECTION_SIDE, image.viewport[0]!);
      x++
    )
      for (let y = 0; y < REFLECTION_SIDE; y++)
        assert.deepEqual(
          [s.resolved.at(x, y), history.at(x, y)],
          [0, 0],
          `pixel ${x},${y} is empty`,
        )
  }
  return [s.resolved.stores - before[0]!, history.stores - before[1]!, s.out.stores - before[2]!]
}

const WHOLE = [2 * REFLECTION_SIDE, REFLECTION_SIDE]

test('a tile cleared whole is not cleared again, each history at its own parity; a resolved tile is, at the next image of each parity', () => {
  const s = surface(2)
  // The target's first layer is written at every reflecting pixel of a clear tile, every image: the planar reflections draw over it. Its
  // second, the coat's share, is not: no pixel of a clear tile carries a coat (a coated pixel traces), so none reads it.
  const images: [Image, number[]][] = [
    // Nothing marked: both tiles written whole, the resolved pixels and the history of parity 0.
    [{ parity: 0, viewport: WHOLE, traced: [] }, [128, 128, 128]],
    // The resolved pixels empty, the history of parity 1 never cleared.
    [{ parity: 1, viewport: WHOLE, traced: [] }, [0, 128, 128]],
    // Tile 0 resolves; tile 1 holds both empty.
    [{ parity: 0, viewport: WHOLE, traced: [0] }, [0, 0, 64]],
    // Tile 0's resolved pixels again, its history of parity 1 untouched by the resolve of parity 0.
    [{ parity: 1, viewport: WHOLE, traced: [] }, [64, 0, 128]],
    // Its history of parity 0, written by that resolve.
    [{ parity: 0, viewport: WHOLE, traced: [] }, [0, 64, 128]],
    [{ parity: 1, viewport: WHOLE, traced: [] }, [0, 0, 128]],
  ]
  for (const [at, [image, stores]] of images.entries())
    assert.deepEqual(
      draw(s, image),
      stores,
      `image ${at}: the resolved pixels, the history, the target`,
    )
})

test('a tile the viewport cuts is cleared within it and marked not empty: its pixels past it are cleared once the viewport holds them', () => {
  const s = surface(2)
  const cut = [REFLECTION_SIDE + REFLECTION_SIDE / 2, REFLECTION_SIDE]
  const half = (REFLECTION_SIDE / 2) * REFLECTION_SIDE
  const images: [Image, number[]][] = [
    // Tile 1 resolves over the whole viewport: its pixels past the next viewport hold the resolve's.
    [{ parity: 0, viewport: WHOLE, traced: [1] }, [64, 64]],
    [{ parity: 1, viewport: cut, traced: [] }, [half, 64 + half]],
    [{ parity: 0, viewport: cut, traced: [] }, [half, half]],
    // The whole viewport again: tile 1 was never cleared whole, its pixels past the cut are.
    [{ parity: 1, viewport: WHOLE, traced: [] }, [64, 64]],
    [{ parity: 0, viewport: WHOLE, traced: [] }, [0, 64]],
  ]
  for (const [at, [image, stores]] of images.entries())
    assert.deepEqual(draw(s, image).slice(0, 2), stores, `image ${at}`)
})

test('the front surface’s clear passes over what its tile holds empty, and writes its depth at every pixel of every image', () => {
  const s = surface(1)
  const image = (parity: number): Image => ({
    parity,
    viewport: [REFLECTION_SIDE, REFLECTION_SIDE],
    traced: [],
  })
  assert.deepEqual(draw(s, image(0), 'clearFront'), [64, 64, 64])
  assert.deepEqual(draw(s, image(1), 'clearFront'), [0, 64, 64])
  assert.deepEqual(draw(s, image(0), 'clearFront'), [0, 0, 64])
})

test('the grid’s classification reads and sets the marks; a closure’s keeps none, and its clear writes every texel', () => {
  const trace = reached(reflectionTraceShader(false), 'classifyTiles')
  assert.ok(trace.has(B.emptyResolved) && trace.has(B.emptyHistory), 'the grid’s')
  const closure = reached(closureClassifyWgsl(), 'classifyClosureTiles')
  assert.ok(!closure.has(B.emptyResolved) && !closure.has(B.emptyHistory), 'no closure’s')
  assert.match(
    closureClassifyWgsl(),
    /fn reflectionTileCleared\(tile:vec2u,viewport:vec2u\)->u32\{return 0u;\}/,
  )
})

test('the marks are three words a tile, counted with the grids, and made again, none set, for resolved pixels other than those they told of', () => {
  const { device, textures, buffers } = fakeDevice()
  const bytes = () =>
    textures.reduce((sum, texture) => sum + (textureBytesOf(texture) ?? 0), 0) +
    buffers.reduce((sum, buffer) => sum + buffer.size, 0)
  const before = bytes()
  const grids = createReflectionGrids(device, 'Trillion3D reflection test', [20, 8])
  assert.equal(bytes() - before, gridBytes(20, 8), 'the budget counts what the grids make')
  const view = (name: string) => ({ name }) as unknown as GPUTextureView
  const resolved = view('resolved')
  const first = grids.emptyMarks(resolved)
  assert.equal(grids.emptyMarks(resolved), first, 'kept while they tell of the same pixels')
  const { width, height, depthOrArrayLayers } = first.texture
  assert.deepEqual([width, height, depthOrArrayLayers], [3, 1, 3], 'a word a tile in three layers')
  const layers = [first.resolved, ...first.history].map(
    (made) => (made as GPUTextureViewDescriptor).baseArrayLayer,
  )
  assert.deepEqual(layers, [0, 1, 2], 'the resolved pixels’, then each parity’s history')
  const other = view('other resolved')
  const again = grids.emptyMarks(other)
  assert.notEqual(again.texture, first.texture, 'another texture holds what no clear wrote')
  assert.equal(grids.emptyMarks(other), again)
})
