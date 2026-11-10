// The page's `material` family: the matter's kinds and graph, and a graph's check and cost, whose
// compiler arrives on first use.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material as matter } from '../../../sdk-core/src/world/material/index.ts'
import { families } from '../session/host/families.ts'
import { material } from './materialFamily.ts'

test("the page's material family keeps every kind of the matter's", () => {
  for (const [name, kind] of Object.entries(matter))
    assert.equal(material[name as keyof typeof matter], kind, name)
})

test('a check and a cost fetch the compiler on first use and answer from it', async () => {
  assert.equal(families.materialGraph.arrived, false, 'nothing fetched before a check')
  const g = material.graph('surface')
  g.output('baseColor', g.add(g.constant(1, 2, 3), g.constant(1, 2)))
  assert.deepEqual(await material.check(g), [
    {
      node: 2,
      output: 'baseColor',
      message: 'Material graph: arithmetic between float3 and float2 is undefined',
    },
  ])
  assert.equal(families.materialGraph.arrived, true)
  await assert.rejects(material.cost(g), { code: 'INVALID_MATERIAL', details: { node: 2 } })
  const seen = material.graph('surface')
  seen.output(
    'opacity',
    seen.componentMask(seen.add(seen.constant(1, 2, 3), seen.constant(1, 2)), 'r'),
  )
  assert.deepEqual(await material.check(seen), [], 'an opaque surface reads no opacity')
  assert.equal((await material.check(seen, { blend: 'blend' }))[0]?.node, 2)
  const ok = material.graph('surface')
  ok.output('opacity', ok.sine(ok.time(), 2))
  assert.deepEqual(await material.check(ok), [])
  assert.deepEqual((await material.cost(ok)).pixel.outputs, [])
  assert.deepEqual((await material.cost(ok, { blend: 'blend' })).pixel.outputs, ['opacity'])
})

test('the value of a parameter is read by the graph family: written over the default, an instance’s over its parent’s', async () => {
  const g = material.graph('surface')
  g.output('roughness', g.scalarParameter('roughness', 0.5))
  const parent = material.meshStandard({ graph: g })
  const instance = material.instance(parent, { roughness: 0.2 })
  assert.equal(await material.parameterValue(g, 'roughness'), 0.5)
  assert.equal(await material.parameterValue(instance.graph!, 'roughness'), 0.2)
  assert.equal(await material.parameterValue(g, 'nothing'), undefined)
})
