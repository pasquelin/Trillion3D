// An instance of a material, a copy of a graph and a parameter collection cost no compile and no
// pipeline: their program is compiled once (`compileOnce.ts`), their values written as any graph's.
import './compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { collectionSlot } from '../../../../sdk-core/src/world/material/graph/collections.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { materialKey } from '../../session/world/repaint.ts'
import {
  COLOR_SAMPLE_WGSL,
  SHADOW_COLOR_SAMPLE_WGSL,
  SHADOW_TILE_POOL_WGSL,
  colorSampleWgsl,
  tilePoolWgsl,
} from '../virtual/wgsl.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { compileGraph } from './compile.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { graphCompiles, internedDeclarations } from './compileOnce.ts'
import { compileKept, isRefusal } from './kept.ts'
import { graphClassKey } from './surfaceClasses.ts'
import { isProgram, programOf, type SurfaceProgram } from './surfaceProgram.ts'

/** A surface whose base colour is a tint parameter times a noise: a program of its own. */
function parentMaterial(seed: number) {
  const g = material.graph('surface')
  const tint = g.channel(g.vectorParameter('tint', [1, 1, 1, 1]), 'rgb')
  g.output('baseColor', g.multiply(tint, g.noise({ scale: seed })))
  return material.meshStandard({ graph: g })
}

const program = (graph: MaterialGraph | undefined) => {
  const made = programOf({ graph })
  assert.ok(isProgram(made))
  return made as SurfaceProgram
}

/** The values `graph` writes, as the table reads them (`Slots.fill`). */
function filled(made: SurfaceProgram, graph: MaterialGraph) {
  const out = new ArrayBuffer(made.compiled.slots.bytes)
  made.compiled.slots.fill(graph, out, 0, () => 0)
  return [...new Float32Array(out, 0, 4)]
}

test('an instance costs no compile and no pipeline: its program, its class and its module are its parent’s', () => {
  const parent = parentMaterial(1.5)
  const own = program(parent.graph)
  const compiles = graphCompiles()
  const instance = material.instance(parent, { tint: [1, 0, 0, 1] })
  const shared = program(instance.graph)
  assert.equal(graphCompiles(), compiles, 'no compile')
  assert.equal(shared.compiled, own.compiled, 'the very program')
  assert.equal(shared.id, own.id, 'the transparent pass’s function')
  assert.equal(graphClassKey(shared, 1), graphClassKey(own, 1), 'the resolve’s class: its pipeline')
  assert.equal(shared.graph, instance.graph, 'its own values')
  assert.deepEqual(filled(shared, instance.graph!), [1, 0, 0, 1])
  assert.deepEqual(filled(own, parent.graph!), [1, 1, 1, 1])
  // A second instance, and a value written to it, compile nothing either.
  const other = material.instance(parent)
  program(other.graph)
  other.graph!.set('tint', [0, 0, 1, 1])
  assert.equal(program(other.graph).compiled, own.compiled)
  assert.equal(graphCompiles(), compiles)
})

test('a node written to the parent compiles its program once, for the parent and every instance', () => {
  const parent = parentMaterial(2.5)
  const instance = material.instance(parent)
  program(parent.graph)
  const compiles = graphCompiles()
  parent.graph!.output('roughness', parent.graph!.constant(0.5))
  const next = program(instance.graph)
  assert.equal(graphCompiles(), compiles + 1, 'the new program')
  assert.equal(program(parent.graph).compiled, next.compiled, 'once for both')
})

test('a copy of a graph worn by another material compiles nothing more', () => {
  const parent = parentMaterial(3.5)
  const own = program(parent.graph)
  const compiles = graphCompiles()
  assert.equal(program(parent.clone().graph).compiled, own.compiled)
  assert.equal(graphCompiles(), compiles)
})

test('what changes a compile is another program: the blend a graph is read under', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('opacity', g.constant(0.5))
  const read = (blend: 'opaque' | 'blend') =>
    compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours', blend })
  const opaque = read('opaque')
  assert.ok(!opaque.functions.opacity, 'an opaque surface reads no opacity')
  assert.ok(read('blend').functions.opacity, 'a blended one does')
  assert.equal(read('opaque'), opaque, 'asked again: the same')
})

test('the atlas read a pass compiles with is another program, the same declaration the same', () => {
  const g = material.graph('volume')
  g.output('emissive', g.channel(g.textureSample(new Texture()), 'rgb'))
  const read = (sample: typeof COLOR_SAMPLE_WGSL) =>
    compileGraph(g, { sample, derivatives: 'neighbours', named: true })
  const camera = read(COLOR_SAMPLE_WGSL)
  const shadow = read(SHADOW_COLOR_SAMPLE_WGSL)
  assert.notEqual(shadow, camera, 'the shadow pool’s read')
  assert.match(wgslModule(camera.wgsl), /uni\.mipBias/, 'the camera’s level offset')
  assert.doesNotMatch(wgslModule(shadow.wgsl), /uni\.mipBias/, 'none in the shadow’s')
  const compiles = graphCompiles()
  assert.equal(read(SHADOW_COLOR_SAMPLE_WGSL), shadow, 'the declaration again: the same')
  assert.equal(graphCompiles(), compiles, 'compiled once')
  // Was: a declaration made again, another object, compiled the program again, silently, and
  // pushed a program in use out of the bound. Its structure is the same: the same program.
  assert.equal(read(colorSampleWgsl(SHADOW_TILE_POOL_WGSL)), shadow, 'a declaration made again')
  assert.equal(graphCompiles(), compiles, 'still compiled once')
  assert.notEqual(read(colorSampleWgsl(tilePoolWgsl('0.5'))), shadow, 'another structure')
})

test('a declaration is interned while a program kept names it, and let go with the last', () => {
  const g = material.graph('volume')
  g.output('emissive', g.channel(g.textureSample(new Texture()), 'rgb'))
  const read = (bias: string) =>
    compileGraph(g, { sample: colorSampleWgsl(tilePoolWgsl(bias)), derivatives: 'neighbours' })
  /** Programs past the bound, each over the camera's declaration, made once: the kept ones. */
  const fill = () => {
    for (let at = 0; at < 300; at++) {
      const plain = material.graph('surface')
      plain.output('baseColor', plain.constant(at / 300, 0, 0))
      compileGraph(plain, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
    }
  }
  fill()
  const interned = internedDeclarations()
  for (let at = 0; at < 40; at++) read(`${at}.25`)
  assert.ok(internedDeclarations() >= interned + 40, 'each structure interned')
  fill()
  assert.equal(internedDeclarations(), interned, 'gone with the programs that named them')
  // A refused compile keeps no program, and interns nothing.
  const refused = material.graph('surface')
  refused.output('baseColor', refused.sqrt(refused.constant(-1)))
  assert.throws(() =>
    compileGraph(refused, {
      sample: colorSampleWgsl(tilePoolWgsl('0.75')),
      derivatives: 'neighbours',
    }),
  )
  assert.equal(internedDeclarations(), interned)
})

test('a refusal is thrown as it comes, kept by none: the pass that asked keeps it for the shape', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.sqrt(g.constant(-1)))
  const read = () => compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  const compiles = graphCompiles()
  assert.throws(read, /sqrt of -1 has no finite value/)
  assert.throws(read, /sqrt of -1 has no finite value/, 'refused again')
  assert.equal(graphCompiles(), compiles + 2, 'compiled at each ask')
  const kept = (): unknown => compileKept(g, 'test', read, false)
  const first = kept()
  assert.ok(isRefusal(first))
  assert.equal(kept(), first, 'the pass keeps its answer')
  assert.equal(graphCompiles(), compiles + 3)
})

test('a world holds one entry for an instance that writes nothing over its parent, one of its own for one that does', () => {
  const parent = parentMaterial(4.5)
  const plain = material.instance(parent)
  assert.equal(materialKey(plain), materialKey(parent))
  plain.name = 'Plain'
  assert.equal(materialKey(plain), materialKey(parent), 'a name draws nothing')
  const tinted = material.instance(parent, { tint: [0, 1, 0, 1] })
  assert.notEqual(materialKey(tinted), materialKey(parent))
  assert.equal(
    materialKey(tinted, false),
    materialKey(parent, false),
    'the same layout: repainted in place',
  )
})

test('a collection parameter compiles to a slot its graph fills with the collection’s value', () => {
  const sky = material.parameterCollection('Sky', { glow: 0.25 })
  try {
    const g = material.graph('surface')
    g.output('emissive', g.collectionParameter(sky, 'glow'))
    const made = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
    assert.deepEqual(made.slots.vectors, [
      { name: collectionSlot('Sky', 'glow'), scalar: true, initial: [0.25] },
    ])
    const out = new ArrayBuffer(made.slots.bytes)
    sky.set('glow', 0.75)
    made.slots.fill(g, out, 0, () => 0)
    assert.equal(new Float32Array(out)[0], 0.75)
  } finally {
    sky.dispose()
  }
})
