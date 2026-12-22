// What a capture and a wait for the pages wait for (`deviceAnswer`, read by `captureAside.ts` and
// by `flushWebgpuPages`): the program of a graph material that joined the scene, compiled off the
// frame.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { programOf, type SurfaceProgram } from '../../materials/graph/surfaceProgram.ts'
import { graphClassKey } from '../../materials/graph/surfaceClasses.ts'
import { deviceAnswer, engineOnItsWay } from './deviceAnswer.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'

test('a capture waits for the program of a graph material that joined: its class compiles before it draws', async () => {
  const armedRt = armed(),
    { rt, compiled } = armedRt
  const scene = census([5])
  Object.assign(rt.vis, { shadeCensus: scene, shadeClasses: await classes(armedRt, [5]) })
  assert.equal(deviceAnswer(rt), undefined, 'nothing to wait for')
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.texCoord(0), g.constant(2)))
  const key = graphClassKey(programOf({ graph: g }) as SurfaceProgram, 5)!
  scene.keys = [5, key]
  scene.moved()
  let answered = false
  const answer = deviceAnswer(rt)
  assert.ok(answer, 'the graph’s class is waited for')
  void answer.then(() => (answered = true))
  await Promise.resolve()
  assert.equal(answered, false, 'not before it compiled')
  await armedRt.land()
  await answer
  assert.equal(rt.vis.shadeClasses!.of(key).ready, true)
  assert.equal(compiled.sync, 0, 'compiled off the frame')
})

test('what is on its way to the images is said: a class that compiles, the pages, the tiles, a capture; nothing once all landed', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  const scene = census([5])
  Object.assign(rt.vis, { shadeCensus: scene, shadeClasses: await classes(armedRt, [5]) })
  const residency = { busy: false, arrivals: 4 },
    counters = { pending: 0 },
    capture = {
      capturing: true,
      slotWanted: false,
      drawing: undefined as Promise<void> | undefined,
    }
  Object.assign(rt, { capture, services: { ...rt.services, residency } })
  Object.assign(rt.vis, { textures: { counters } })
  assert.deepEqual(engineOnItsWay(rt), [])
  void rt.vis.shadeClasses!.of(6).prepare()
  residency.busy = true
  Object.assign(counters, { pending: 3, served: 5 })
  capture.drawing = Promise.resolve()
  Object.assign(rt.gpu, { targetGrant: { mode: 'held', settled: false, done: Promise.resolve() } })
  const [programs, ...others] = engineOnItsWay(rt)
  assert.match(programs.what, /^programs compiling: \S/)
  assert.deepEqual(others, [
    { what: 'targets in flight', done: 0 },
    { what: 'pages entering the pool', done: 4 },
    { what: 'texture tiles loading', done: 5 },
    { what: 'a capture drawing', done: 0 },
  ])
  assert.equal(capture.slotWanted, false, 'read, never asked for')
  await armedRt.land()
  residency.busy = false
  counters.pending = 0
  capture.drawing = undefined
  rt.gpu.targetGrant = undefined
  assert.deepEqual(engineOnItsWay(rt), [])
})
