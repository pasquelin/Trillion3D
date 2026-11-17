// A pool drawn as a mesh a particle (`ParticleBirth.mesh`, `meshDrawWgsl.ts`, `meshDraw.ts`), the
// shipped draw run on the processor: the mesh's corners scaled by the size — the height by the
// aspect —, tumbling about an axis its birth draws or along its velocity; on the device its corners
// uploaded once a mesh into rows of its arena's tables, its heads holding its corners a particle, its
// pipelines a culled triangle list, its group binding its arena's tables.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { drawScope } from './drawScope.fixture.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { writtenBytes } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import {
  ParticleEmitter,
  type ParticleEmitterSpec,
} from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { drawModules } from './moduleSet.ts'
import { particleDrawShader } from './particlesWgsl.ts'
import { DRAW, DRAW_FLOATS, writeDrawWords } from '../drawWords.ts'
import { structOf } from './stepRun.fixture.ts'
import { createWebgpuParticles } from './webgpuParticles.ts'
import { NO_GATE } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** A triangle in the xy plane, and its corners as the draw reads them. */
const TRIANGLE = { positions: [1, 0, 0, 0, 1, 0, 0, 0, 0] }
const CORNERS = [1, 0, 0, 1, 0, 1, 0, 1, 0, 0, 0, 1]
const round = (x: number[]) => x.map((n) => Math.round(n * 1e5) / 1e5 + 0)
/** The image's target and depth, the same at every image: a group is made again for its own causes. */
const SCENE = {} as GPUTextureView

type Program = {
  vs: (v: number, i: number) => { local: number[] }
  meshTurn: (slot: number, heading: number[], angle: number) => number[]
}
/** The mesh draw of a pool of `spec`, its slots' particles at (5, 0, 0) moving at `velocity`,
 *  turned by `rotation`, half width 0.5 and half height 1. */
function program(spec: Partial<ParticleEmitterSpec>, velocity: number[], rotation = 0) {
  const { pool } = new ParticleEmitter({ capacity: 4, mesh: TRIANGLE, ...spec })
  const words = new Float32Array(DRAW_FLOATS)
  writeDrawWords(words, pool, IDENTITY, [0, 0, 0, 0], 4)
  const particle = {
    position: [5, 0, 0, 0],
    velocity: [...velocity, 2],
    shape: [0.5, 1, rotation, 0],
    color: [1, 1, 1, 1],
  }
  return shaderRun<Program>(
    particleDrawShader(drawModules(pool.spawn)),
    ['vs', 'meshTurn'],
    drawScope(
      { ...structOf(DRAW, words.buffer), clip: new Mat(IDENTITY) },
      [particle, particle, particle, particle],
      { tables: [0, 1, 2].map((c) => CORNERS.slice(c * 4, c * 4 + 4)) },
    ),
  )
}

test('a mesh stands at its particle, scaled by its size, its height by its aspect', () => {
  const p = program({}, [0, 0, 0])
  assert.deepEqual(round(p.vs(0, 0).local), [5.5, 0, 0])
  assert.deepEqual(round(p.vs(1, 0).local), [5, 1, 0])
})

test('it tumbles about an axis its birth draws, by its rotation', () => {
  const p = program({}, [0, 0, 0], Math.PI / 2)
  const turns = [0, 1, 2, 3].map((slot) => round(p.meshTurn(slot, [0, 0, 0], Math.PI / 2)))
  for (const q of turns) {
    assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-5, 'a unit turn')
    assert.ok(Math.abs(q[3] - Math.SQRT1_2) < 1e-5, 'a quarter turn')
  }
  assert.equal(new Set(turns.map(String)).size, 4, 'each birth its own axis')
  // The corner's distance from the particle stays the scaled one.
  const offset = p.vs(0, 1).local.map((x, a) => x - [5, 0, 0][a])
  assert.ok(Math.abs(Math.hypot(...offset) - 0.5) < 1e-5)
  assert.notDeepEqual(round(offset), [0.5, 0, 0], 'turned')
})

test('along its velocity, its x axis heads where it goes', () => {
  const up = program({ mesh: { ...TRIANGLE, facing: 'velocity' } }, [0, 3, 0])
  assert.deepEqual(round(up.vs(0, 0).local), [5, 0.5, 0])
  const back = program({ mesh: { ...TRIANGLE, facing: 'velocity' } }, [-2, 0, 0])
  assert.deepEqual(round(back.vs(0, 0).local), [4.5, 0, 0], 'heading back along x')
  // Heading up, turned a quarter about it: its y, first laid along −x, then along +z.
  const turned = program({ mesh: { ...TRIANGLE, facing: 'velocity' } }, [0, 3, 0], Math.PI / 2)
  assert.deepEqual(round(turned.vs(1, 0).local), [5, 0, 1])
})

test('a mesh is refused unless its triangles are whole and its facing named; a ribbon draws in its place', () => {
  for (const mesh of [
    { positions: [0, 0] },
    { positions: [0, 0, 0, 1, 1, 1] },
    { positions: TRIANGLE.positions, indices: [0, 1, 3] },
    { ...TRIANGLE, facing: 'up' },
  ])
    assert.throws(
      () => new ParticleEmitter({ capacity: 1, mesh } as never),
      /^Error: PARTICLE_MESH/,
      JSON.stringify(mesh),
    )
  const looks = (spec: Partial<ParticleEmitterSpec>) =>
    drawModules(new ParticleEmitter({ capacity: 1, mesh: TRIANGLE, ...spec }).pool.spawn)
  const image = { width: 2, height: 2 }
  assert.deepEqual(
    [looks({}).mesh, looks({ ribbon: {} }).mesh, looks({ flipbook: { image } }).flipbook],
    ['tumble', 'none', 'none'],
    'a ribbon in its place; no picture',
  )
})

/** The floats last written into a buffer labelled with `suffix`. */
function lastFloats(gpu: ReturnType<typeof fakeDevice>, suffix: string) {
  const write = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(suffix)).at(-1)!
  return [...new Float32Array(writtenBytes(write).slice().buffer)]
}

test('on the device its corners take rows of its arena’s tables, its heads hold them, its triangles culled', async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const pool = new ParticleEmitter({ capacity: 8, lifetime: 2, mesh: TRIANGLE }).pool
  pool.birth(4)
  const frame = () => {
    const encoder = gpu.device.createCommandEncoder()
    pool.advance(0.01)
    step.run([pool], encoder)
    const view = { encoder, target: SCENE, depth: SCENE }
    return step.draw([pool], {
      ...view,
      size: [8, 8],
      viewProj: IDENTITY,
      world: IDENTITY,
      eye: [0, 0, 0],
      gate: NO_GATE,
    })
  }
  let draws = 0
  for (let i = 0; i < 8 && !draws; i++, await tick()) draws = frame()
  assert.equal(draws, 1)
  const tables = gpu.buffers.filter((b) => b.label?.endsWith(' arena tables'))
  assert.equal(tables.length, 1, 'no buffer of its own')
  assert.deepEqual(lastFloats(gpu, ' arena tables'), CORNERS)
  const heads = gpu.writes.filter(
    ({ buffer, offset }) => buffer.label?.endsWith(' state') && offset === 0,
  )
  assert.deepEqual(
    heads.map((write) => new Uint32Array(writtenBytes(write).slice().buffer)[0]),
    [4, 3],
    'an empty window, then three corners a particle',
  )
  const pipelines = gpu.renderPipelines.filter((p) => p.label?.includes('particle draw'))
  assert.ok(
    pipelines.every(
      (p) => p.primitive?.topology === 'triangle-list' && p.primitive.cullMode === 'back',
    ),
  )
  const [group] = gpu.bindGroups.filter((g) => [...g.entries].length === 7).slice(-1)
  assert.equal(([...group.entries][3].resource as { buffer: GPUBuffer }).buffer, tables[0])
  // Its mesh gone, a disc's four.
  pool.respawn(new ParticleEmitter({ capacity: 8, lifetime: 2 }).pool.spawn, true)
  frame()
  const last = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' state')).at(-1)!
  assert.equal(new Uint32Array(writtenBytes(last).slice().buffer)[0], 4)
  // Given a mesh of indices, its corners read through them, in the rows the last gave back; the
  // pool gone, its arena goes with it.
  const mesh = { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [2, 1, 0] }
  pool.respawn(new ParticleEmitter({ capacity: 8, lifetime: 2, mesh }).pool.spawn, true)
  for (let i = 0; i < 6 && !frame(); i++) await tick()
  const corners = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' arena tables')).at(-1)!
  assert.deepEqual(
    [corners.offset, lastFloats(gpu, ' arena tables')],
    [0, [0, 1, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1]],
  )
  step.run([], gpu.device.createCommandEncoder())
  destroyRetired(gpu.device)
  assert.ok(gpu.destroyed.includes(tables[0]))
})

test("a sorted mesh's list and an emptied window hold its corners a particle", async () => {
  const gpu = fakeDevice(),
    step = createWebgpuParticles(gpu.device, (e) => assert.fail(`${e}`))
  const pool = new ParticleEmitter({ capacity: 8, lifetime: 2, mesh: TRIANGLE, sort: 'viewDepth' })
    .pool
  pool.birth(4)
  const seen = { viewProj: IDENTITY, eye: [0, 0, 0], time: 0, world: IDENTITY, gate: NO_GATE }
  for (let i = 0; i < 8; i++, await tick())
    step.run([pool], gpu.device.createCommandEncoder(), seen)
  const [list] = gpu.buffers.filter((b) => b.label?.endsWith(' sorted'))
  const listWords = new Uint32Array((list as unknown as { data: Uint8Array }).data.slice().buffer)
  assert.equal(listWords[0], 3, 'its list draws three corners a particle')
  pool.restart()
  step.run([pool], gpu.device.createCommandEncoder(), seen)
  const last = gpu.writes.filter(({ buffer }) => buffer.label?.endsWith(' state')).at(-1)!
  assert.deepEqual([...new Uint32Array(writtenBytes(last).slice().buffer)].slice(0, 2), [3, 0])
})
