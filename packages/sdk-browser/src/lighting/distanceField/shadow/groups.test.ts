// The groups of the passes that list a sun's meshes (`dfshLightGroups`) are held through the engine's
// identity of what they bind: the programs, the view, the mesh scene and its generation. A scene's
// generation is a count inside that scene, which a new scene starts again at 0: a key of the
// generation alone kept the groups of the scene before, its fields bound, once the new one reached
// the same count.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshFieldScene } from '../meshFieldScene.ts'
import { createDfshState } from './frame.ts'
import { dfshLightGroups, releaseDfshGroups } from './groups.ts'
import type { DfshPrograms } from './pipelines.ts'
import type { DfshView } from './view.ts'

/** A device that counts the groups it makes. */
function countingDevice() {
  const counted = { made: 0 }
  const device = {
    createBindGroup: (descriptor: GPUBindGroupDescriptor) => ({ descriptor, made: ++counted.made }),
  } as unknown as GPUDevice
  return { counted, device }
}

const programs = { layouts: { cull: {}, offsets: {}, scatter: {} } } as unknown as DfshPrograms
const buffers = () =>
  ({
    params: {},
    culledObjects: {},
    objectArgs: {},
    tileCounts: {},
    tileOffsets: {},
    tileData: {},
    nextOffset: {},
  }) as unknown as DfshView

/** A mesh scene at `generation`, its fields' entries its own buffers. */
const scene = (generation: number) => {
  const fields = [{}, {}, {}]
  return {
    generation,
    count: 1,
    bindEntries: (first: number) =>
      fields.map((buffer, k) => ({ binding: first + k, resource: { buffer } })),
  } as unknown as MeshFieldScene
}

test('the same programs, view and mesh scene keep the groups: asked again, they make none', () => {
  const { counted, device } = countingDevice()
  const state = createDfshState()
  const view = buffers()
  const objects = scene(1)
  const first = dfshLightGroups(state, device, programs, view, objects)
  assert.equal(counted.made, 3, 'the cull, the offsets and the scatter')
  assert.equal(dfshLightGroups(state, device, programs, view, objects), first)
  assert.equal(counted.made, 3)
})

test('a new mesh scene at the generation of the one before makes the groups again', () => {
  const { counted, device } = countingDevice()
  const state = createDfshState()
  const view = buffers()
  const first = dfshLightGroups(state, device, programs, view, scene(1))
  // The new scene's count started again at 0 and reached 1 at its first fields, as the old one had.
  const second = dfshLightGroups(state, device, programs, view, scene(1))
  assert.notEqual(second, first, 'the new scene’s fields are bound')
  assert.equal(counted.made, 6)
})

test('the same mesh scene at a new generation, or a new view, makes the groups again', () => {
  const { counted, device } = countingDevice()
  const state = createDfshState()
  const view = buffers()
  const objects = scene(1)
  const first = dfshLightGroups(state, device, programs, view, objects)
  ;(objects as { generation: number }).generation = 2
  const rebuilt = dfshLightGroups(state, device, programs, view, objects)
  assert.notEqual(rebuilt, first, 'the scene’s fields made again are bound')
  assert.notEqual(dfshLightGroups(state, device, programs, buffers(), objects), rebuilt)
  assert.equal(counted.made, 9)
})

test('groups let go name nothing, and are made again at the next image', () => {
  const { counted, device } = countingDevice()
  const state = createDfshState()
  const view = buffers()
  const objects = scene(1)
  dfshLightGroups(state, device, programs, view, objects)
  releaseDfshGroups(state.groups)
  assert.equal(state.groups.groups, undefined)
  assert.equal(state.groups.identity.next.length, 0, 'the identity names no view nor scene')
  assert.ok(dfshLightGroups(state, device, programs, view, objects))
  assert.equal(counted.made, 6)
})
