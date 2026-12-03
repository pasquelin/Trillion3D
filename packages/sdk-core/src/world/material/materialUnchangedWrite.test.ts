// A page's write of the value a material holds: no wearer told, nothing allocated.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Material } from './material.ts'
import { leastHeapGrowth } from '../../runtime/collect.fixture.ts'

test('a number, a flag or a name written as the material holds it tells no wearer; another value does', () => {
  const material = new Material('meshStandard', { roughness: 0.4 })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  const version = material.version
  material.roughness = 0.4
  material.transparent = false
  material.side = 'front'
  assert.equal(writes, 0, 'as it is: no wearer told')
  assert.equal(material.version, version, 'as it is: no revision')
  material.roughness = 0.5
  assert.equal(writes, 1, 'another value: told once')
  material.needsUpdate = true
  assert.equal(writes, 2, 'the explicit change is told as ever')
  // A field read through a getter alone is refused, even of the value it reads: no write.
  assert.throws(() => Reflect.set(material, 'domain', material.domain), TypeError)
})

test('a flag and a name written each tick as the material holds them allocate nothing', () => {
  // Fields holding no fraction: a number held as one may be boxed by the runtime's own read of the
  // field a proxy's write is checked against, whatever the guard does. Ten thousand ticks, as every
  // proof of the harness measures: a write that allocates makes at least twelve bytes, 240 kB over
  // them, while the runtime's own work in a round (its compiles landing) stays a constant the
  // bound leaves under it.
  const material = new Material('meshStandard', { vertexColors: true, side: 'double' })
  let writes = 0
  material._listeners.subscribe(() => writes++)
  const least = leastHeapGrowth(() => {
    material.vertexColors = true
    material.side = 'double'
  })
  assert.ok(least < 50_000, `${least} bytes over ten thousand ticks`)
  assert.equal(writes, 0, 'as it is: no wearer told')
  // A getter with its setter, written as it reads, is a field written as it is: nothing told.
  material.needsUpdate = false
  assert.equal(writes, 0, 'needsUpdate written as it reads: nothing told')
})
