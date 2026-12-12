// The closure slices of the surface record and the resolve that writes them: the layout a view's most closures asks, the record that holds
// it, the closure offsets word, and the module of a material of several closures, the single-closure module left as it was.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../graph/surfaceProgram.ts'
import { shadeShader, SHADE_SHADER } from '../../visibility/shader/shadeWgsl.ts'
import { SURFACE_BYTES_PER_PIXEL } from './surfaceBuffer.ts'
import { createSurfaceBuffer } from './surfaceAllocation.ts'
import { closureOffsetsOf } from './closureOffsets.ts'
import { treeProgram } from './surfaceClosures.fixture.ts'
import { valid } from '../../gpu/core/wgslNames.fixture.ts'
import {
  closureColourLayers,
  closureCoverageLayer,
  closureFlagsLayerOf,
  closureOffsetsLayerOf,
  SURFACE_WORD_LAYERS,
  closureWordLayers,
  closuresHeld,
} from './surfaceOutputs.ts'

test('a view of one closure holds no slice, a view of several two colour layers each past the first, a coverage word each, five words (flags and lobes) each past the first and the offsets', () => {
  assert.deepEqual([0, 1, 1.5].map(closuresHeld), [1, 1, 1])
  assert.equal(closuresHeld(8), 8)
  assert.deepEqual([1, 2, 3, 8].map(closureColourLayers), [0, 2, 4, 14])
  assert.deepEqual([1, 2, 3, 8].map(closureWordLayers), [0, 8, 14, 44])
  // The offsets are the last layer, the closure flags follow the coverages, five layers each: the layers the shaders compute, read from their text.
  const expression = /return (.*);\}$/.exec(closureFlagsLayerOf.text)![1].replace(/(\d)u\b/g, '$1')
  const flagsLayer = new Function('held', 'closure', `return ${expression}`) as (
    held: number,
    closure: number,
  ) => number
  assert.match(closureOffsetsLayerOf.text, /return closureFlagsLayerOf\(held,held\);\}$/)
  assert.deepEqual(
    [2, 3, 8].map((held) => flagsLayer(held, held)),
    [8, 14, 44],
  )
  assert.deepEqual(
    [2, 3, 8].map((held) => SURFACE_WORD_LAYERS + closureWordLayers(held) - 1),
    [8, 14, 44],
  )
  assert.deepEqual(
    [
      [2, 1],
      [3, 1],
      [3, 2],
      [8, 7],
    ].map(([held, k]) => flagsLayer(held, k)),
    [3, 4, 9, 39],
  )
  assert.deepEqual([0, 1, 7].map(closureCoverageLayer), [1, 2, 8])
})

test('the closure offsets are packed as relative steps of four bits, the first closure first', () => {
  assert.deepEqual([0, 1].map(closureOffsetsOf), [0, 0])
  assert.equal(closureOffsetsOf(2), 0x10)
  assert.equal(closureOffsetsOf(3), 0x110)
  assert.equal(closureOffsetsOf(8), 0x11111110)
  // A ninth closure is not packed.
  assert.equal(closureOffsetsOf(9), 0x11111110)
})

test('a record of several closures holds their layers; of one it is the single-closure record', () => {
  const plain = fakeDevice({ limits: { maxTextureDimension2D: 4096 } })
  const one = createSurfaceBuffer(plain.device, 64, 32)
  const same = createSurfaceBuffer(plain.device, 64, 32, { closures: 1 })
  assert.equal(same.allocationBytes, one.allocationBytes)
  assert.equal(same.layers, one.layers)
  assert.equal(one.closures, 1)
  assert.equal(one.allocationBytes, 64 * 32 * SURFACE_BYTES_PER_PIXEL + 8 + 16)
  const many = fakeDevice({ limits: { maxTextureDimension2D: 4096 } })
  const three = createSurfaceBuffer(many.device, 64, 32, { closures: 3 })
  assert.equal(three.closures, 3)
  // The base and the normal, the emission and occlusion, two layers each of the two closures past the first.
  const layersOf = (name: string) =>
    many.textures.find((t) => t.label === `Trillion3D surface ${name}`)!.depthOrArrayLayers
  assert.equal(layersOf('colours'), 3 + 4)
  assert.equal(layersOf('words'), 1 + 14)
  // Their first layer and their count ride above the emission's layer in the head's word.
  assert.equal(three.layers >>> 16, (3 << 8) | 3)
  assert.equal(three.layers & 0xffff, 2)
  assert.equal(three.allocationBytes - one.allocationBytes, 64 * 32 * (4 * 8 + 14 * 4))
})

test('the module of a material of several closures stores them; that of one closure is the single-closure module', () => {
  const three = shadeShader({ graph: treeProgram(4) })
  assert.match(three, /fn storeClosures\(at:vec2u\)/)
  assert.match(three, /var<private> closureOuts:array<ClosureOut,3>/)
  assert.match(three, /storeClosures\(at\.xy\);/)
  // The third closure is the base of a layering: its word holds the weight its top leaves it.
  assert.match(three, /closureOuts\[2\]\.coverage=closureWeightedWord\(/)
  // The offsets word follows the last coverage layer, for the material's three closures held to what the record holds.
  assert.match(three, /vec4u\(closureOffsets\(min\(3u,held\.y\)\),/)
  assert.match(three, new RegExp(`fn closureOffsets\\(n:u32\\).*${closureOffsetsOf(8)}u`))
  valid(three)
  // The closures past the first are written only where the record holds them, and add their emission, weighed by their coverage, to the pixel's.
  assert.match(three, /if\(mgHeld\.y>2u\)/)
  assert.match(three, /emissive\+=.*\*saturate\(/)
  // Fitted to one closure, the tree is a graph of one: the module has none of it.
  const one = shadeShader({ graph: treeProgram(1) })
  assert.doesNotMatch(one, /closureOuts|storeClosures|surfaceClosures/)
  valid(one)
  assert.doesNotMatch(SHADE_SHADER, /closureOuts|storeClosures|surfaceClosures/)
})

test('a closure blended from several slabs is mixed by its subtree; the first closure blended reads the blend', () => {
  const first = shadeShader({ graph: treeProgram(4, 'first') })
  assert.match(first, /let mgBlend0=mgClosureBlend\d+\(mgPixel,mgGiven\);/)
  assert.match(first, /rgb=saturate\(mgBlend0\.base\)/)
  assert.match(first, /let mgMap=mgBlend0\.normal;/)
  assert.match(first, /struct MgBlend\{/)
  assert.match(first, /closureOuts\[0\]\.coverage=closureCoverageWord\(saturate\(mgBlend0\.cov\)\)/)
  valid(first)
  // A blend in the second closure: the closure is stored from the blend's fields, the normal bent from its.
  const second = shadeShader({ graph: treeProgram(2, 'second') })
  assert.match(second, /let mgBlend1=mgClosureBlend\d+\(mgPixel,mgGiven\);/)
  assert.match(second, /closureOuts\[1\]\.baseMetal=vec4f\(saturate\(mgBlend1\.base\)/)
  assert.match(second, /bendNormal\(mgN0,mgTk,mgBk,.*mgBlend1\.normal\)/)
  valid(second)
})

test('the base of a vertical layering stores the luminance weight its top leaves it, and weighs its emission by it', () => {
  const g = material.graph('surface')
  const top = g.weightClosure(g.slab({ baseColor: g.constant(1, 0, 0) }), 0.4)
  const base = g.slab({ baseColor: g.constant(0, 1, 0), emissive: g.constant(0, 0, 3) })
  g.closures(g.verticalLayer(top, base))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  const closures = program.compiled.closures!.flat.closures
  assert.deepEqual(closures[0]!.layers, [])
  assert.deepEqual(closures[1]!.layers, [{ tops: [0], outside: 0 }])
  const text = shadeShader({ graph: program.compiled })
  // The top's coverage is its weight; the weight is squared (the view's and the light's attenuation), the first closure keeps the full one.
  assert.match(text, /let mgLayer=\(1\.0-saturate\(saturate\(0\.4/)
  assert.match(text, /closureOuts\[1\]\.coverage=closureWeightedWord\(1\.0,mgLayer\*mgLayer\);/)
  assert.match(text, /closureOuts\[0\]\.coverage=closureCoverageWord\(/)
  assert.match(text, /emissive\+=.*\*saturate\(1\.0\)\*mgLayer;/)
  valid(text)
})
