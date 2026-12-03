// The layouts of the reflection trace's kernels (`traceLayouts`) hold every binding of group 0 the kernel's code reaches
// (a pipeline asks the layout for each one it uses), and the scene stage, which reads the surface atlas, holds the layers a
// hit reads and no more.
// The ray texture and the program text of the rays are `traceLayoutsRays.test.ts`'s.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hardwareSceneLayout,
  REFLECTION_TRACE_BINDINGS as B,
  traceLayouts,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import { limitOf } from '../../../../../../tests/kit/fakeDevice/limitRules.ts'
import { reflectionTraceShader } from './trace.ts'
import {
  KERNELS,
  device,
  reached,
} from '../../../lighting/reflections/trace/traceLayouts.fixture.ts'

for (const statistics of [false, true]) {
  test(`every kernel's layout holds the bindings its code reaches${statistics ? ', counting' : ''}`, () => {
    const program = reflectionTraceShader(statistics)
    const layouts = traceLayouts(device, statistics) as unknown as Record<
      string,
      { entries: { binding: number }[] }
    >
    for (const [entry, layout] of Object.entries(KERNELS)) {
      const held = new Set(layouts[layout].entries.map(({ binding }) => binding))
      for (const [binding, name] of reached(program, entry))
        assert.ok(held.has(binding), `${entry} reaches ${name} (${binding}), its layout holds none`)
    }
  })
}

// Seven: the rays sent whole to the triangles are listed by the ray generation, not by this stage. Mutant: the list bound here again.
test('the field’s scene stage holds one storage buffer under the guarantee, and the guarantee’s to count: every device counts', () => {
  const buffers = (statistics: boolean) => {
    const { scene } = traceLayouts(device, statistics) as unknown as Record<
      string,
      { entries: { buffer?: { type?: string } }[] }
    >
    return scene.entries.filter(({ buffer }) => buffer?.type?.endsWith('storage')).length
  }
  // WebGPU's guarantee, from the specification's table, not from the code under test.
  const guarantee = limitOf('maxStorageBuffersPerShaderStage')
  assert.equal(buffers(false), guarantee - 1)
  assert.equal(buffers(true), guarantee)
})

test('the scene stage reads the cache’s depth, direct, indirect and final layers, the feedback and the tables, and no other layer', () => {
  const program = reflectionTraceShader(false)
  const names = [...reached(program, 'traceScene').values()]
  for (const name of [
    'surfaceTables',
    'scDepthAtlas',
    'scFinalAtlas',
    'scFeedback',
    'gdfObjectGrid',
  ])
    assert.ok(names.includes(name), name)
  // The library's layers beside those a hit reads, the albedo, normal and emission, are in no kernel's reach nor its layout.
  const reads = [B.imprints, B.imprints + 1, B.imprints + 7, B.imprints + 8]
  const layers = [...program.matchAll(/@group\(0\)\s*@binding\((\d+)\)\s*var\s+(sc\w+Atlas)/g)]
  assert.deepEqual(
    layers.filter(([, binding]) => !reads.includes(Number(binding))).map(([, , name]) => name),
    ['scAlbedoAtlas', 'scNormalAtlas', 'scEmissiveAtlas'],
  )
  for (const [, binding, name] of layers)
    assert.equal(names.includes(name), reads.includes(Number(binding)), name)
  const layout = traceLayouts(device, false).scene as unknown as { entries: { binding: number }[] }
  const held = layout.entries.map(({ binding }) => binding)
  assert.ok(
    reads.every((binding) => held.includes(binding)),
    'what a hit reads is bound',
  )
  assert.ok(
    ![B.imprints + 2, B.imprints + 3, B.imprints + 4].some((binding) => held.includes(binding)),
  )
})

test('the ray generation alone draws a ray’s direction, from the blue noise at the grid texel and the image’s turn, and no other kernel reads it', () => {
  const program = reflectionTraceShader(false)
  assert.ok(program.includes('blueNoiseVec2(g,reflectionView.temporal.x)'))
  assert.ok(!program.includes('additive2d'), 'no plastic-number sequence beside it')
  assert.ok(reached(program, 'generateRays').has(B.blue), 'generateRays reads the noise')
  for (const entry of [
    'classifyTiles',
    'clearTracing',
    'traceScreen',
    'traceScene',
    'resolveSurface',
    'temporalSurface',
  ])
    assert.ok(!reached(program, entry).has(B.blue), `${entry} does not`)
  const layouts = traceLayouts(device, false) as unknown as Record<
    string,
    { entries: { binding: number; storageTexture?: { access: string } }[] }
  >
  const entry = layouts.generate.entries.find(({ binding }) => binding === B.blue)
  assert.equal(entry?.storageTexture?.access, 'read-only', 'generate binds it as read-only storage')
  for (const kernel of ['screen', 'scene'])
    assert.ok(
      !layouts[kernel].entries.some(({ binding }) => binding === B.blue),
      `${kernel} binds no noise`,
    )
  const hardware = hardwareSceneLayout(device) as unknown as { entries: { binding: number }[] }
  assert.ok(
    !hardware.entries.some(({ binding }) => binding === B.blue),
    'nor does the scene stage through the scene’s triangles',
  )
})

test('a mirror casts its reflection about its normal, and the roughness a ray is drawn at is the smooth-biased one', () => {
  const program = reflectionTraceShader(false)
  assert.ok(program.includes('if(own.top<0.001){ray.R=reflect(-own.V,own.topN);}'))
  assert.ok(program.includes('reflectionTopRay(own.topN,own.V,own.top,u)'))
  assert.ok(
    program.includes('return r*x*x*(3.0-2.0*x);'),
    'the smoothstep of the roughness up to the bias',
  )
  assert.ok(program.includes('if(!(bias>0.0)){return r;}'), 'none at a bias of zero')
})

test('the tile jitter of a block of two across and one down alternates by row and frame index, which is not the turn of the ray directions; a block one pixel across has none', () => {
  const program = reflectionTraceShader(false)
  assert.ok(program.includes('let turn=reflectionView.temporal.z;'))
  assert.ok(program.includes('if(block.x<2u){return vec2u(0u);}'))
  assert.ok(program.includes('if(block.y<2u){return vec2u((g.y+turn)%2u,0u);}'))
})

test('the scene stage through the scene’s triangles holds the bindings its code reaches and no other (not the cut’s tables, which the trace of the triangles alone reads), and neither the field nor its grid', () => {
  const program = reflectionTraceShader(false, true)
  const reachedHere = reached(program, 'traceScene')
  const layout = hardwareSceneLayout(device) as unknown as { entries: { binding: number }[] }
  const held = new Set(layout.entries.map(({ binding }) => binding))
  for (const [binding, name] of reachedHere)
    assert.ok(held.has(binding), `traceScene reaches ${name} (${binding}), its layout holds none`)
  // Only reachable bindings: the answer reads the triangles the trace kept, so the cut's tables (the culling's bindings 1, 6, 7 and 9,
  // which the surface stage's pixels moved off) are in the trace's layout alone.
  for (const binding of held)
    assert.ok(reachedHere.has(binding), `binding ${binding} is never reached`)
  for (const binding of [1, 6, 7, 9]) assert.ok(!held.has(binding), `no cut's table at ${binding}`)
  assert.notEqual(B.normals, 1)
  const names = [...reachedHere.values()]
  for (const name of ['hitInstances', 'scFeedback']) assert.ok(names.includes(name), name)
  assert.ok(!names.some((name) => name.startsWith('gdf')), 'no field is marched')
  assert.ok(!held.has(B.field) && !held.has(B.grid), 'neither the field nor its grid is bound')
  // The scene trace's own group holds its four bindings from 0.
  assert.match(program, /@group\(2\)\s*@binding\(0\)\s*var<uniform>\s+stParams/)
})

test('a drawn lobe ray is the mirror of the view about the drawn half vector, no fold under the surface', () => {
  const program = reflectionTraceShader(false)
  assert.ok(program.includes('return reflect(-V,normalize(h.x*f.T+h.y*f.B+h.z*N));'))
  assert.ok(!program.includes('min(dot(L,N),0.0)'))
})

test('no kernel binds more storage textures than a stage holds (four): the ray’s depth, direction and cone angle are layers of one ray texture, not textures of their own', () => {
  const program = reflectionTraceShader(false)
  assert.ok(!program.includes('rayDataOut') && !program.includes('rayDataIn'))
  assert.ok(!('rayDataOut' in B) && !('rayDataIn' in B))
  for (const statistics of [false, true]) {
    const layouts = traceLayouts(device, statistics) as unknown as Record<
      string,
      { entries: { binding: number; storageTexture?: { viewDimension?: string } }[] }
    >
    for (const [kernel, layout] of Object.entries(layouts)) {
      const storage = layout.entries.filter(({ storageTexture }) => storageTexture)
      assert.ok(storage.length <= 4, `${kernel} binds ${storage.length} storage textures`)
    }
    const rays = layouts.screen.entries.find(({ binding }) => binding === B.rays)
    assert.equal(rays?.storageTexture?.viewDimension, '2d-array', 'the rays are an array')
  }
  // The ray generation writes the depth in the first layer; the resolve reads it there.
  assert.ok(program.includes('textureStore(surfaceRays,texel,REFLECTION_RAY_DEPTH,'))
  assert.ok(program.includes('textureLoad(surfaceRaysRead,g,REFLECTION_RAY_DEPTH,0)'))
})
