// What a closure past the first keeps in the shade module: its occlusion, its specular and lobes, the fused layering, its emission and a weight.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../graph/surfaceProgram.ts'
import { shadeShader } from '../../visibility/shader/shadeWgsl.ts'
import { closureWriter } from '../../visibility/shader/shadeClosuresWgsl.ts'
import { closureCountOf, closureSlotsOf } from '../closures/viewClosures.ts'
import { treeProgram, valid } from './surfaceClosures.fixture.ts'

test("the pixel's occlusion is its first closure's alone: the reference keeps one material occlusion for the pixel, no closure past the first stores its own", () => {
  const g = material.graph('surface')
  const first = g.slab({ baseColor: g.constant(1, 0, 0), ambientOcclusion: g.constant(0.5) })
  const second = g.slab({ baseColor: g.constant(0, 1, 0), ambientOcclusion: g.constant(0.25) })
  g.closures(g.horizontalMix(first, second, 0.5))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  const { slabs, flat } = program.compiled.closures!
  const own = slabs.get(flat.closures[1].members[0].slab)!.ambientOcclusion
  assert.ok(own, 'the second slab compiles its occlusion')
  const text = shadeShader({ graph: program.compiled })
  // Declared, never called by the closure writer: one occurrence, its declaration.
  assert.equal(text.split(`${own}(`).length - 1, 1)
  valid(text)
})

test('a closure past the first keeps its own specular and lobes: flags and a lobes texel in its word layers, the first closure marked where only a later one has a lobe', () => {
  const g = material.graph('surface')
  const plain = g.slab({ baseColor: g.constant(1, 0, 0), roughness: g.constant(0.4) })
  const coated = g.slab({
    baseColor: g.constant(0, 1, 0),
    specular: g.constant(0.8),
    clearCoat: g.constant(1),
    clearCoatRoughness: g.constant(0.1),
    anisotropy: g.constant(0.5),
  })
  g.closures(g.horizontalMix(plain, coated, 0.5))
  const program = programOf({ graph: g }, undefined, 2)
  assert.ok(isProgram(program))
  const text = shadeShader({ graph: program.compiled })
  valid(text)
  // The second closure computes its lobes at its own normal, from its slab's outputs, and keeps its specular in the bits the first closure's takes.
  assert.match(text, /var mgLobes=physicalValues\(Nk,coatBase,/)
  assert.match(
    text,
    /closureOuts\[1\]\.lobes=physicalTexel\(mgLobes\);closureOuts\[1\]\.flags\|=64u;/,
  )
  assert.match(text, /closureOuts\[1\]\.flags\|=specularFlag\(/)
  // Its flags (the pixel's but for the specular and the lobe mark) and the four words of its texel follow the coverages, the offsets last.
  assert.match(
    text,
    /textureStore\(wordsOut,at,closureFlagsLayerOf\(held\.y,1u\),vec4u\(\(closureBase&~65344u\)\|closureOuts\[1\]\.flags/,
  )
  assert.match(
    text,
    /textureStore\(wordsOut,at,closureFlagsLayerOf\(held\.y,1u\)\+4u,vec4u\(closureOuts\[1\]\.lobes\[3\]/,
  )
  assert.match(text, /closureOffsetsLayerOf\(held\.y\),vec4u\(/)
  // The first closure has no lobe: it is marked all the same, with an empty texel, so that the pixel lights as one that holds lobes.
  assert.match(text, /\(\(closureOuts\[1\]\.flags\)&64u\)!=0u\)\{\n {2}textureStore\(lobesOutput,/)
  // A tree whose slabs wire neither has none of it.
  const bare = shadeShader({ graph: treeProgram(4) })
  assert.doesNotMatch(bare, /mgLobes|lobesOutput,vec2i\(pos/)
  valid(bare)
})

test('the fused vertical layering shows the base only where the top is absent, as the separate closures do (an opaque top has no transmittance)', () => {
  const g = material.graph('surface')
  const top = g.slab({ baseColor: g.constant(1, 0, 0) })
  const base = g.slab({ baseColor: g.constant(0, 1, 0) })
  g.closures(g.verticalLayer(top, base, true))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  const text = program.compiled.wgsl.text
  // The base's share is what the top leaves uncovered, over the coverage (the reference's SurfaceBottom over Coverage).
  assert.match(text, /let bf\d+=\(1\.0-tc\d+\)\*bc\d+\/max\(1e-10,cv\d+\);/)
  valid(shadeShader({ graph: program.compiled }))
})

test("the first closure's emission is weighed by its coverage as every closure's", () => {
  const g = material.graph('surface')
  const lit = g.slab({ baseColor: g.constant(1, 0, 0), emissive: g.constant(0, 2, 0) })
  const dark = g.slab({ baseColor: g.constant(0, 1, 0), emissive: g.constant(0, 0, 3) })
  g.closures(g.horizontalMix(lit, dark, 0.25))
  const program = programOf({ graph: g }, undefined, 8)
  assert.ok(isProgram(program))
  const writer = closureWriter(program.compiled)!
  assert.match(writer.emission, /^ \{\n {2}emissive\*=saturate\(/)
  assert.match(writer.after, /emissive\*=saturate\(/)
  assert.match(writer.choice, /emissive\*=saturate\(/)
  // A closure at full coverage keeps the pixel's emission as it is.
  const plain = material.graph('surface')
  plain.closures(plain.addClosures(plain.slab({}), plain.slab({})))
  const whole = programOf({ graph: plain }, undefined, 8)
  assert.ok(isProgram(whole))
  assert.ok(!closureWriter(whole.compiled)!.after.includes('emissive*='))
})

test('a tree that flattens to one closure carrying a weight keeps it: a writer, and a record that holds two closures', () => {
  const weighted = material.graph('surface')
  weighted.closures(
    weighted.weightClosure(weighted.slab({ emissive: weighted.constant(0, 2, 0) }), 0.3),
  )
  const program = programOf({ graph: weighted }, undefined, 8)
  assert.ok(isProgram(program))
  assert.equal(closureCountOf(program.compiled), 1)
  assert.equal(closureSlotsOf(program.compiled), 2)
  const text = shadeShader({ graph: program.compiled })
  assert.match(text, /closureOuts\[0\]\.coverage=closureCoverageWord\(saturate\(0\.3/)
  assert.match(text, /emissive\*=saturate\(saturate\(0\.3/)
  valid(text)
  // A weight of one, and a graph without a tree, are the plain one closure: no writer, one slot, the text as it was.
  for (const make of [
    (g: ReturnType<typeof material.graph>) => g.closures(g.weightClosure(g.slab({}), 1)),
    (g: ReturnType<typeof material.graph>) => g.closures(g.slab({})),
    () => undefined,
  ]) {
    const g = material.graph('surface')
    make(g)
    const plain = programOf({ graph: g }, undefined, 8)
    assert.ok(isProgram(plain))
    assert.equal(closureSlotsOf(plain.compiled), 1)
    assert.equal(closureWriter(plain.compiled), undefined)
  }
})
