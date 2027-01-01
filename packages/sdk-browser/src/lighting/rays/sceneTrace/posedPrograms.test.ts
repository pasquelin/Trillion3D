// The two texts of a program that casts rays: a scene that deforms nothing runs the one that names no pose, and the other waits for its first deformed mesh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'
import { reflectionTraceShader } from '../../../modules/reflections/kit.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { createMaskHold } from './sceneMaskHold.ts'
import { isReady } from './sceneMaskHold.fixture.ts'
import {
  NO_SCENE_MASKS,
  oncePerDeviceOverPrograms,
  posedProgramsOf,
  type SceneMaskPrograms,
} from './sceneMaskPrograms.ts'
import { AT_REST, POSED, ST_POSED_WGSL } from './sceneTraceDeformWgsl.ts'
import { tracedProgramsOf } from './sceneTraceImage.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'

const reflection = (programs: SceneMaskPrograms) =>
  reflectionTraceShader(false, true, 'none', WORD_LIGHT_FORMAT, undefined, programs)
const swap = (text: string, from: string, to: string) => {
  assert.ok(text.includes(from), from)
  return text.replaceAll(from, to)
}

test('the reflections’ program names a pose only over the posed set, and is the text at rest once its insertions are taken out', () => {
  const rest = reflection(NO_SCENE_MASKS),
    posed = reflection(posedProgramsOf(NO_SCENE_MASKS))
  assert.doesNotMatch(rest, /stPosed|poseWord|deformWord|StDeform|stDeformOf|stWork|stSpend/)
  let bare = swap(posed, `${ST_POSED_WGSL}\n`, '')
  bare = swap(bare, 'deformWord:u32,poseWord:u32,', '')
  for (const part of [
    'field',
    'own',
    'none',
    'start',
    'corners',
    'load',
    'open',
    'enter',
    'box',
  ] as const)
    bare = swap(bare, POSED[part], AT_REST[part])
  assert.equal(bare, rest)
})

test('a scene wants the posed set while it places a mesh that deforms, the same one each time, and the set at rest before and after', () => {
  const cast: { rayTracing: object; left: boolean } = { rayTracing: {}, left: false }
  const deformation = { recordRanks: [] as number[], tracks: { playing: [] }, rests: () => 0 }
  const layout = { selectionRoots: [cast], ranksEpoch: 0, rootsLeft: 0 }
  const rt = {
    layout,
    vis: { rasters: { pixelPrograms: [] }, drawsCopies: false, deformation },
  } as unknown as Parameters<typeof tracedProgramsOf>[0]
  const still = {} as RayTracing,
    moving = { deformations: {} } as unknown as RayTracing
  const rest = tracedProgramsOf(rt, still)
  assert.ok(!rest.posed)
  deformation.recordRanks.push(0)
  const posed = tracedProgramsOf(rt, moving)
  assert.ok(posed.posed)
  assert.equal(tracedProgramsOf(rt, moving), posed)
  assert.equal(tracedProgramsOf(rt, still), rest, 'its tree is no part of the rays yet')
  cast.left = true
  layout.rootsLeft++
  assert.equal(tracedProgramsOf(rt, moving), rest, 'let go, though the table keeps its deformation')
  layout.selectionRoots.push({ ...cast, left: false })
  deformation.recordRanks.push(1)
  assert.equal(tracedProgramsOf(rt, moving), posed, 'another one came')
})

test('the first mesh that deforms is met at rest until every pass has its posed kernels; gone and come back, none compiles again', () => {
  const hold = createMaskHold(),
    rest = NO_SCENE_MASKS,
    posed = posedProgramsOf(rest)
  const made: string[] = [],
    done = { a: false, b: false }
  // As each pass keeps its kernels: once a device and a set.
  const kernels = oncePerDeviceOverPrograms((_, name: 'a' | 'b', programs) => {
    made.push(`${name} ${programs.posed ? 'posed' : 'rest'}`)
    return {
      get ready() {
        return !programs.posed || done[name]
      },
      programs,
    }
  })
  const device = {} as GPUDevice
  const passes = {
    a: (programs: SceneMaskPrograms) => kernels(device, 'a', programs),
    b: (programs: SceneMaskPrograms) => kernels(device, 'b', programs),
  }
  let frame = 0
  const image = (wanted: SceneMaskPrograms) => {
    const settled = hold.settle(wanted, ++frame, undefined, NO_GATE)
    const held = (['a', 'b'] as const).map(
      (name) => hold.use(name, '', passes[name], isReady)?.programs,
    )
    assert.equal(held[0], held[1], 'one set for every pass of an image')
    assert.equal(settled, held[0], 'what the image admits its poses by is what its kernels are')
    return held[0]
  }
  for (let n = 0; n < 3; n++) assert.equal(image(rest), rest)
  assert.deepEqual(made, ['a rest', 'b rest'], 'a scene that deforms nothing makes no posed kernel')
  for (let n = 0; n < 3; n++) assert.equal(image(posed), rest)
  done.a = true
  for (let n = 0; n < 3; n++) assert.equal(image(posed), rest, 'b still compiles')
  done.b = true
  image(posed)
  assert.equal(image(posed), posed)
  const count = made.length
  assert.equal(count, 4)
  for (let turn = 0; turn < 3; turn++) {
    image(rest)
    assert.equal(image(rest), rest)
    image(posed)
    assert.equal(image(posed), posed)
  }
  assert.equal(made.length, count)
})
