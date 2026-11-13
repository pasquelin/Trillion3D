// The path tracer's shade holds a pipeline for each class of the hits and a module for each graph
// program (`shadeHitPipelines.ts`), one set of them a device: a class let go (`classLetGo`) leaves
// every set at the next frame entry (`pruneHitShades`), the module of its program with the last
// class of it. Where nothing pruned them: every graph a page traced kept its pipelines and its
// module text for the device's life.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf, type SurfaceProgram } from '../../materials/graph/surfaceProgram.ts'
import {
  classLetGo,
  forgetGraphClassWearer,
  graphClassKey,
  releaseGraphClasses,
} from '../../materials/graph/surfaceClasses.ts'
import { pruneHitShades, shadePipelinesFor } from './shadeHitPipelines.ts'

test('a class let go leaves the shade of the hits, its program’s module with it', () => {
  const { device } = fakeDevice()
  const modules: string[] = []
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) => (modules.push(descriptor.code), make(descriptor))
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale: 5.25 }))
  const program = programOf({ graph })
  assert.ok(isProgram(program))
  const key = graphClassKey(program as SurfaceProgram, 1)!
  const set = shadePipelinesFor(device, false, false)
  const held = set.of(key)
  const made = modules.length
  const wearer = {}
  releaseGraphClasses([key], wearer)
  pruneHitShades(device)
  assert.equal(set.of(key), held, 'worn: kept')
  for (let at = 0; at < 3; at++) releaseGraphClasses([], wearer)
  assert.ok(classLetGo(key))
  pruneHitShades(device)
  assert.notEqual(set.of(key), held, 'let go: out of the set, made anew where asked again')
  assert.equal(modules.length, made + 1, 'its module made again: the one held went with it')
  forgetGraphClassWearer(wearer)
})
