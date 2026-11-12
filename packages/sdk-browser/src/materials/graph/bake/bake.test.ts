// A material graph as the HLOD bake reads it (`bakeProgram.ts`): the runtime's own compiles, their
// texture reads and context the bake's (`bakeWgsl.ts`), the functions the bake calls run here in
// JavaScript as the shader reads them; the outputs held as the runtime's passes hold them, a slab's
// lobes the bake does not read left out; the nodes it freezes; and its textures read as their
// nodes' are (`bakeJob.test.ts`: what a job names beside the graph).
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../../sdk-core/src/world/material/graph/api.ts'
import type {
  GraphBakeWire,
  GraphTextureFile,
  GraphVariantWire,
} from '../../../../../sdk-core/src/contracts/graphBakeAbi.ts'
import { AFFINE } from '../../../../../sdk-core/src/texture/contract.ts'
import { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { shaderRun } from '../../texture/shaderRun.fixture.ts'
import { bakeGraph } from './bakeProgram.ts'
import { BAKE_PRELUDE } from './bakeWgsl.ts'
import { rand3dPcg16 } from '../noiseHash.fixture.ts'

type Baked = Extract<GraphBakeWire, { drawn: unknown }>
type Point = { uv0: number[]; uv1: number[]; world: number[]; normal: number[]; colour: number[] }
type Shade = Record<string, number | number[]>

/** `graph` translated, refused by the test where the bake refuses it. */
function baked(graph: MaterialGraph, textures?: Record<number, GraphTextureFile>): Baked {
  const wire = bakeGraph({ graph, textures })
  if ('refused' in wire) throw new Error(wire.refused.message)
  return wire
}

/** A point of a floor facing +z at `uv`, at the world's place `world`. */
const point = (uv: number[], world = [uv[0], uv[1], 0]): Point => ({
  uv0: uv,
  uv1: uv,
  world,
  normal: [0, 0, 1],
  colour: [1, 1, 1, 1],
})

/** The function `name` of `wire` — its outputs, or with `_mask` its mask alone — at `uv`, its
 *  neighbours a sixteenth along each axis, each texture read noted in `reads` and given as its
 *  coordinate and the slot's rank. */
function run<T = Shade>(wire: GraphVariantWire, uv: number[], reads: number[][] = [], name = '') {
  const words = new Uint32Array(wire.values)
  const code = `${wgslModule(...BAKE_PRELUDE)}\n${wire.code}`
  const entry = `${wire.entry}${name}`
  const program = shaderRun<Record<string, (...args: unknown[]) => T>>(code, [entry], {
    mgNeighbour: [],
    rand3dPcg16,
    bake_word: (at: number) => [...words.slice(at * 4, at * 4 + 4)],
    graph_texture_size: () => [4, 4],
    graph_texture: (slot: number, at: number[], dx: number[], dy: number[]) => {
      reads.push([slot, ...at, ...dx, ...dy])
      return [at[0], at[1], slot, 1]
    },
  })
  const step = 1 / 16
  const right = point([uv[0] + step, uv[1]])
  const below = point([uv[0], uv[1] + step])
  return program[entry](point(uv), right, below, 0)
}

/** Each number of `values` to four places. */
const near = (values: number | number[]) =>
  [values].flat().map((value) => Math.round(value * 1e4) / 1e4)

test('a graph bakes the outputs the runtime compiles, reading its textures over the footprint of its neighbours', () => {
  const g = material.graph('surface')
  const read = g.textureSample(undefined, {})
  g.output('baseColor', g.multiply(g.channel(read, 'rgb'), g.constant(0.5, 0.25, 1)))
  g.output('roughness', g.scalarParameter('rough', 0.7))
  const wire = baked(g, { [read.node]: { image: 'Images/rock.png' } }).drawn
  assert.deepEqual(wire.textures, [
    {
      image: 'Images/rock.png',
      srgb: true,
      wrapS: 'repeat',
      wrapT: 'repeat',
      flipY: true,
      transform: [1, 0, 0, 1, 0, 0],
    },
  ])
  assert.equal(wire.mesh, false, 'the first texture set alone: a tile of it holds its look')
  assert.ok(!/struct MgContext|fn colorSample/.test(wire.code), 'the prelude is the bake’s own')
  const reads: number[][] = []
  const shade = run(wire, [0.25, 0.5], reads)
  assert.deepEqual(near(shade.baseColor), [0.125, 0.125, 0])
  assert.deepEqual(near(shade.roughness), [0.7], 'its parameter from the values')
  assert.deepEqual(near(shade.metallic), [0], 'an output not wired is its fallback')
  assert.deepEqual(near(shade.normal), [0, 0, 1])
  assert.deepEqual(near(reads[0]), [0, 0.25, 0.5, 0.0625, 0, 0, 0.0625])
})

test('the outputs are held as the runtime’s passes hold them, the mask and the normal as they are', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(2, -1, 0.5))
  g.output('roughness', g.constant(1.5))
  g.output('metallic', g.constant(-0.5))
  g.output('specular', g.constant(3))
  g.output('emissive', g.constant(-1, 2, 0))
  g.output('ambientOcclusion', g.constant(4))
  g.output('opacityMask', g.constant(2))
  g.output('normal', g.constant(0, 0, 3))
  const shade = run(baked(g).drawn, [0.5, 0.5])
  assert.deepEqual(near(shade.baseColor), [1, 0, 0.5])
  assert.deepEqual(near([shade.roughness, shade.metallic, shade.specular].flat()), [1, 0, 1])
  assert.deepEqual(near(shade.emissive), [0, 2, 0], 'the emission not below zero, unbounded above')
  assert.deepEqual(near(shade.ambientOcclusion), [1])
  assert.deepEqual(near(shade.opacityMask), [2])
  assert.deepEqual(near(shade.normal), [0, 0, 3])
})

test('a graph is compiled for the opaque passes — masked where it wires a mask — and for a blended surface, each reading its own alpha', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('opacity', g.constant(0.25))
  g.output('opacityMask', g.componentMask(g.texCoord(), 'r'))
  const wire = baked(g)
  assert.equal(wire.masked, true)
  assert.notEqual(wire.drawn.entry, wire.blended.entry)
  const drawn = run(wire.drawn, [0.75, 0.5])
  assert.deepEqual(near([drawn.opacityMask, drawn.opacity].flat()), [0.75, 1], 'the mask alone')
  const blended = run(wire.blended, [0.75, 0.5])
  assert.deepEqual(near([blended.opacityMask, blended.opacity].flat()), [1, 0.25], 'the opacity')
  assert.deepEqual(near(run<number>(wire.drawn, [0.75, 0.5], [], '_mask')), [0.75])
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  assert.equal(baked(plain).masked, false)
})

test('what depends on the time or the camera reads its frozen value: the camera at the origin, looking along the normal', () => {
  const g = material.graph('surface')
  g.output('emissive', g.add(g.time(), g.constant(1)))
  g.output('baseColor', g.cameraVector())
  g.output('specular', g.componentMask(g.cameraPosition(), 'r'))
  g.output('roughness', g.componentMask(g.worldPosition(true), 'r'))
  g.output('metallic', g.componentMask(g.pixelNormal(), 'b'))
  const shade = run(baked(g).drawn, [0.5, 0.5])
  assert.deepEqual(near(shade.emissive), [1, 1, 1], 'the time is zero')
  assert.deepEqual(near(shade.baseColor), [0, 0, 1], 'the view direction is the vertex normal')
  assert.deepEqual(near(shade.specular), [0], 'the camera at the origin')
  assert.deepEqual(near(shade.roughness), [0.5], 'a place from the camera is the place')
  assert.deepEqual(near(shade.metallic), [1], 'the pixel normal is the vertex normal')
  const told = baked(g).drawn.frozen.map(({ kind }) => kind)
  assert.ok(told.includes('pixel normal'), told.join())
})

test('what a copy of a model’s instances carries reads none, as on a mesh that is no copy: a random number of 0, nothing faded', () => {
  const g = material.graph('surface')
  g.output('roughness', g.add(g.perInstanceRandom(), g.constant(0.25)))
  g.output('metallic', g.perInstanceFadeAmount())
  const shade = run(baked(g).drawn, [0.5, 0.5])
  assert.deepEqual(near(shade.roughness), [0.25], 'the random number is 0')
  assert.deepEqual(near(shade.metallic), [1], 'nothing faded')
})

test('a graph reading a vector noise bakes, its functions the prelude’s', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorNoise({ position: g.constant(0.5, 0.5, 0.5) }))
  const wire = baked(g).drawn
  assert.ok(wire.code.includes('mgVectorCellnoise('), 'the graph calls it')
  assert.ok(!wire.code.includes('fn mgVectorCellnoise'), 'declared once, in the prelude')
  // The hash of the cell the position lies in, the lattice's origin, each word to a unit.
  const cell = rand3dPcg16([0, 0, 0]).map((word) => word / 65535)
  assert.deepEqual(near(run(wire, [0.5, 0.5]).baseColor), near(cell), 'that cell’s colour')
})

test('a graph of closures bakes the one closure its tree folds into, as Unreal bakes a simplified material', () => {
  for (const blended of [true, false]) {
    const g = material.graph('surface')
    const red = g.slab({ baseColor: g.constant(1, 0, 0), roughness: g.constant(0.2) })
    const blue = g.slab({ baseColor: g.constant(0, 0, 1), roughness: g.constant(0.6) })
    g.closures(g.horizontalMix(red, blue, 0.5, blended))
    const shade = run(baked(g).drawn, [0.5, 0.5])
    assert.deepEqual(near(shade.baseColor), [0.5, 0, 0.5], 'purple, never its first slab')
    assert.deepEqual(near(shade.roughness), [0.4])
  }
})

test('a closure tree blended from slabs tells the time its slabs and its mix read frozen', () => {
  const g = material.graph('surface')
  const red = g.slab({ baseColor: g.constant(1, 0, 0) })
  const glow = g.multiply(g.constant(1, 1, 1), g.time())
  const blue = g.slab({ baseColor: g.constant(0, 0, 1), emissive: glow })
  g.closures(g.horizontalMix(red, blue, g.time(), true))
  const told = baked(g).drawn.frozen.map(({ kind }) => kind)
  assert.ok(told.includes('time'), told.join())
  assert.ok(baked(g).drawn.code.includes('time'), 'the code reads the time')
})

test('the outputs the bake does not read are not compiled: an offset reads no texture and needs no mesh', () => {
  const g = material.graph('surface')
  const read = g.textureSample(undefined, {})
  g.output('baseColor', g.constant(0.5, 0.5, 0.5))
  g.output('worldPositionOffset', g.multiply(g.channel(read, 'rgb'), g.vertexNormal()))
  const wire = baked(g).drawn
  assert.deepEqual(wire.textures, [], 'its texture names no image, and is not refused')
  assert.equal(wire.mesh, false)
})

/** A graph of two slabs mixed — blended into one closure or not —, red over a blue one whose
 *  lobes the bake does not read are wired as `lobes` makes them. */
function lobed(
  lobes: (g: MaterialGraph) => Parameters<MaterialGraph['slab']>[0],
  blended: boolean,
) {
  const g = material.graph('surface')
  const red = g.slab({ baseColor: g.constant(1, 0, 0) })
  const blue = g.slab({ baseColor: g.constant(0, 0, 1), ...lobes(g) })
  g.closures(g.horizontalMix(red, blue, 0.5, blended))
  return g
}

test('a slab’s lobes the bake does not read are not compiled: their texture asks no image', () => {
  for (const blended of [true, false]) {
    const g = lobed((graph) => {
      const read = graph.textureSample(undefined, {})
      return { anisotropy: graph.componentMask(graph.channel(read, 'rgb'), 'r') }
    }, blended)
    const wire = baked(g).drawn
    assert.deepEqual(
      wire.textures,
      [],
      'its anisotropy’s texture names no image, and is not refused',
    )
    assert.deepEqual(near(run(wire, [0.5, 0.5]).baseColor), [0.5, 0, 0.5])
  }
})

test('a slab’s lobes the bake does not read are not compiled: they freeze nothing and need no mesh', () => {
  for (const blended of [true, false]) {
    const g = lobed((graph) => ({ clearCoat: graph.time(), cloth: graph.fresnel() }), blended)
    const wire = baked(g).drawn
    assert.deepEqual(wire.frozen, [], 'its coat’s time and its cloth’s camera are not told')
    assert.equal(wire.mesh, false, 'a camera frozen along the normal is not read')
  }
})

test('a texture is read as its node’s texture is, under what its file names over it', () => {
  const texture = new Texture()
  Object.assign(texture, { wrapS: 'mirror', flipY: false, rotation: Math.PI / 2 })
  texture.offset.set(0.5, 0)
  const g = material.graph('surface')
  const read = g.textureSample(texture, {})
  g.output('baseColor', g.channel(read, 'rgb'))
  /** The affine part of a texture's transform, as the runtime's sampling words carry it. */
  const affine = (t: Texture) => near(AFFINE.map((entry) => t.transform[entry]))
  const own = baked(g, { [read.node]: { image: 'a.png' } }).drawn.textures[0]
  assert.deepEqual(
    { ...own, transform: near(own.transform) },
    {
      image: 'a.png',
      srgb: true,
      wrapS: 'mirror',
      wrapT: 'repeat',
      flipY: false,
      transform: affine(texture),
    },
  )
  assert.deepEqual(near(own.transform), [0, -1, 1, 0, 0.5, 0], 'turned a quarter, slid')
  const named = { image: 'a.png', colorSpace: 'linear', wrapS: 'clamp', repeat: [2, 2] } as const
  const over = baked(g, { [read.node]: named }).drawn.textures[0]
  assert.deepEqual([over.srgb, over.wrapS, over.flipY], [false, 'clamp', false])
  const stretched = texture.clone()
  stretched.repeat.set(2, 2)
  assert.deepEqual(near(over.transform), affine(stretched))
  assert.notDeepEqual(affine(stretched), affine(texture))
})

test('the nodes the bake freezes are listed by their rank and what they read, those its outputs reach alone', () => {
  const g = material.graph('surface')
  const time = g.time()
  const pan = g.panner({ speed: [1, 0] })
  const held = g.panner({ speed: [1, 0], time: g.constant(2) })
  const fresnel = g.fresnel()
  const cameraRelative = g.worldPosition(true)
  g.output('emissive', g.add(g.add(g.channel(cameraRelative, 'rgb'), time), g.constant(0)))
  g.output('baseColor', g.appendVector(g.add(pan, held), fresnel))
  g.output('worldPositionOffset', g.objectPosition())
  const wire = baked(g).drawn
  assert.deepEqual(
    wire.frozen.map(({ node, kind }) => [node, kind]),
    [
      [time.node, 'time'],
      [pan.node, 'time'],
      [fresnel.node, 'camera vector'],
      [cameraRelative.node, 'camera position'],
    ],
  )
  assert.equal(wire.mesh, true, 'a camera, frozen along the normal, needs the mesh')
})
