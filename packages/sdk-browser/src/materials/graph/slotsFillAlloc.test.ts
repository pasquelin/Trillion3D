// The values of a graph written at each image — a decal's (`decalFrame.ts`), a light function's —
// allocate nothing (`Slots.fill`, `Slots.current`): the word views of the buffer are kept, each
// parameter's numbers copied by index and each texture read where its slot is written, where each
// fill made two views, a closure, a list a scalar and a slice a vector, an iterator and a pair a
// slot, and the textures' list twice over, and each read of the textures two lists and two
// closures. Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph } from './compile.ts'
import { Slots } from './layout.ts'

test('the values and textures of a graph written at each image allocate nothing', () => {
  const map = new Texture(),
    other = new Texture()
  const g = material.graph('surface')
  const sampled = g.textureSample(undefined, { texture: g.textureParameter('map', map) })
  const tinted = g.vectorParameter('tint', [1, 1, 1])
  g.output('baseColor', g.multiply(g.channel(sampled, 'rgb'), tinted))
  g.output('roughness', g.scalarParameter('wet', 0.25))
  // Written by name: a vector of three numbers, a scalar, the texture in place of its own.
  g.set('tint', [0.2, 0.4, 0.6])
  g.set('wet', 0.5)
  g.set('map', other)
  const graph = g as unknown as MaterialGraph
  const { slots } = compileGraph(graph, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  // Past a head of 64 bytes, as a decal's uniform holds its own first.
  const out = new ArrayBuffer(64 + slots.bytes)
  const textures: Texture[] = []
  const slotOf = (texture: Texture) => (texture === other ? 7 : undefined)
  let refused = 0
  const bytes = grown(() => {
    slots.current(graph, textures)
    if (!slots.fill(graph, out, 64, slotOf)) refused++
  }, [Slots.prototype.current, Slots.prototype.fill])
  assert.equal(refused, 0, 'each texture has its slot')
  assert.deepEqual(textures, [other], 'the texture written by name')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  const floats = new Float32Array(out, 64),
    words = new Uint32Array(out, 64)
  const vector = (name: string) => slots.vectors.findIndex((slot) => slot.name === name) * 4
  const tint = vector('tint')
  assert.deepEqual([...floats.subarray(tint, tint + 4)], [0.2, 0.4, 0.6, 1].map(Math.fround))
  assert.equal(floats[vector('wet')], 0.5)
  assert.equal(words[Math.max(slots.vectors.length, 1) * 4], 7, 'its texture at its slot')
})
