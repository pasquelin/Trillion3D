// What a job names beside a material graph, as its host translates it for the HLOD bake
// (`bakeProgram.ts`): a texture's settings the engine does not read refuse the graph, naming its
// node, as a node the runtime refuses does — its material then baked as its glTF holds it, the job
// going on —; the material's own clip value goes with the graph; and the one translation both hosts
// take (`bakedMaterials.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { GraphTextureFile } from '../../../../../sdk-core/src/contracts/graphBakeAbi.ts'
import { resolveMaterials } from '../../../../../sdk-core/src/contracts/materialOptions.ts'
import { bakeGraph } from './bakeProgram.ts'
import { withBakedGraphs } from './bakedMaterials.ts'

test('a texture’s settings the engine does not read refuse its graph, naming its node, the job going on', () => {
  const g = material.graph('surface')
  const read = g.textureSample(undefined, {})
  g.output('baseColor', g.channel(read, 'rgb'))
  const named = [
    { repeat: [Number.NaN, 1] },
    { offset: [0, Number.POSITIVE_INFINITY] },
    { rotation: Number.NaN },
    { flipY: 'yes' },
    { repeatFirst: 1 },
  ]
  for (const settings of named) {
    const file = { image: 'a.png', ...settings } as unknown as GraphTextureFile
    const wire = bakeGraph({ graph: g, textures: { [read.node]: file } })
    assert.ok('refused' in wire && wire.refused.node === read.node, JSON.stringify(settings))
  }
  assert.ok('drawn' in bakeGraph({ graph: g, textures: { [read.node]: { image: 'a.png' } } }))
})

test('a material’s own clip value goes with its graph, which the HLOD cuts its mask at', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output('opacityMask', g.componentMask(g.texCoord(), 'r'))
  const none = bakeGraph({ graph: g })
  assert.ok(
    'drawn' in none && none.clip === undefined,
    'none named: its glTF cutoff, else the default',
  )
  for (const clip of [0.6, 0, -0.2]) {
    const wire = bakeGraph({ graph: g, opacityMaskClipValue: clip })
    assert.ok('drawn' in wire && wire.clip === clip, JSON.stringify(wire))
  }
  const wrong = bakeGraph({ graph: g, opacityMaskClipValue: Number.NaN })
  assert.ok('refused' in wrong, JSON.stringify(wrong))
})

test('a graph the runtime refuses is its refusal, naming its node', () => {
  const g = material.graph('surface')
  const read = g.textureSample(undefined, {})
  g.output('baseColor', g.channel(read, 'rgb'))
  assert.deepEqual(bakeGraph({ graph: g }), {
    refused: { node: read.node, message: 'Material graph: a texture node names no image' },
  })
  const wrong = material.graph('surface')
  const bad = wrong.cross(wrong.constant(1, 0, 0), wrong.constant(1, 0))
  wrong.output('baseColor', bad)
  const refusal = bakeGraph({ graph: wrong.toJSON() })
  assert.ok('refused' in refusal && refusal.refused.node === bad.node, JSON.stringify(refusal))
})

test('both hosts translate a job’s graphs once, a job naming none kept as it is', () => {
  const plain = { materials: { Stone: { sky: false } } }
  assert.equal(withBakedGraphs(plain), plain)
  assert.equal(withBakedGraphs(undefined), undefined)
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  const job = withBakedGraphs({ materials: { Rust: { sky: false, graph: { graph: g.toJSON() } } } })
  const wire = resolveMaterials(job.materials)!.Rust
  assert.equal(wire.sky, false)
  assert.ok(
    wire.graph && 'drawn' in wire.graph && wire.graph.drawn.code.includes(wire.graph.drawn.entry),
  )
})
