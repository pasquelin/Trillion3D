// What a copy of a model's instances carries reaches the scene trace as it reaches a raster: each
// placement's copy words (its random number, its fade group's word, the centre of its bounds) in
// the trace's table — five words a placement past the materials once the session draws copies,
// none before, written where they moved —; the any-hit test of a mask that reads them cuts a copy
// inside its fade band as a raster's cutout test does, and every module over such a mask names only
// what it declares.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { toHalf } from '../../../../../math/src/float/half.ts'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { graphRastersOf } from '../../../materials/graph/graphRasters.ts'
import { GRAPH_HEADER } from '../../../materials/table/materialLayout.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { unresolvedNames } from '../../../gpu/core/wgslNames.fixture.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { families } from '../../../session/host/families.ts'
import { seatInstanceData } from '../../../session/world/models/copyData.ts'
import { fadeGroupOf } from '../../../session/world/models/copyFades.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { ptFinishProgram, ptTraceProgram } from '../../pathTracing/traceProgram.ts'
import { copyFadesOf } from '../../../frame/render/placementTables.ts'
import {
  TRACED_MASK_FLAGS,
  TRACED_MATERIAL_AT as A,
  TRACED_MATERIAL_WORDS,
} from '../../reflections/translucency/materialWords.ts'
import { sceneMaskProgramsOf } from './sceneMaskPrograms.ts'
import { sceneMaskWgsl } from './sceneMaskWgsl.ts'
import { sceneTraceWgsl } from './sceneTraceWgsl.ts'
import { sceneCopiesOf } from './sceneCopies.ts'
import { SCENE_COPY_WORDS, type TracedCopyReader } from './sceneCopyWgsl.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { ensureSceneTrace, sceneTraceWords } from './sceneTraceResources.ts'
import { SCENE_CULL_WORDS, SCENE_TRACE_PARAMS } from './sceneTraceWgsl.ts'
import { CULLING, fileOf, testHold } from './sceneTraceTable.fixture.ts'

await families.modelCopies.load()

/** The cutting programs of a session whose foliage is cut by its copies' fade
 *  (`opacityMask` = `perInstanceFadeAmount`). */
function fadingFoliage() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.constant(0, 1, 0))
  graph.output('opacityMask', graph.perInstanceFadeAmount())
  const programs = sceneMaskProgramsOf(graphRastersOf([{ graph }]))
  assert.equal(programs.length, 1)
  return programs
}

test('every module over a mask that reads a copy declares every name it reads: the scene trace’s any-hit test and the path tracer’s', () => {
  const programs = fadingFoliage()
  const trace = wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)])
  assert.match(trace, /mgInstance=stCopyOf\(placement\);return maskGraphValue\(/)
  for (const [name, text] of Object.entries({
    trace,
    pathTrace: ptTraceProgram(programs),
    pathFinish: ptFinishProgram(programs),
  }))
    assert.deepEqual(unresolvedNames(text), [], name)
  // A mask that reads none reads no copy word.
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  plain.output('opacityMask', plain.sine(plain.time(), 2))
  const none = sceneMaskProgramsOf(graphRastersOf([{ graph: plain }]))
  assert.doesNotMatch(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, none)]),
    /stCopyOf/,
  )
})

/** The table's words where the material words begin, and the copy words. */
const MATERIAL_WORD = 64,
  COPY_WORD = 128

/** `stMaskKeeps` of the program over `programs`, run in JavaScript on placement 1 wearing a surface
 *  cut by its graph at 0.5, whose copy words are `copy` (none for a table that holds none: its words
 *  then stand where a placement's would wrap to, which none may read), its world at the eye `metres`
 *  behind the copy along x. */
function anyHit(programs: ReturnType<typeof fadingFoliage>, metres: number, copy?: number[]) {
  const words = new Uint32Array(256)
  const material = MATERIAL_WORD + TRACED_MATERIAL_WORDS
  words[material + A.map] = 0
  words[material + A.mask] = TRACED_MASK_FLAGS.masked | TRACED_MASK_FLAGS.graph
  if (copy) words.set(copy, COPY_WORD + SCENE_COPY_WORDS)
  else words.set(FADING, (NO_INDEX + SCENE_COPY_WORDS) % 2 ** 32)
  const run = shaderRun<{ stMaskKeeps: (...args: unknown[]) => boolean }>(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)]),
    ['stMaskKeeps'],
    {
      stTable: words,
      stParams: { materialWord: MATERIAL_WORD, copyWord: copy ? COPY_WORD : NO_INDEX },
      stEyeZ: () => [0, 0, 0, 0],
      worldsWorldAtEye: () => new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -metres, 0, 0, 1]),
      materialAt: () => ({ graph: 1, cut: 0.5 }),
      materialTableRecord: () => [programs[0]!.key, GRAPH_HEADER.mask, 0, 0],
      graphFrame: { clock: [0, 0, 0, 0], eye: [0, 0, 0, 0], before: [0, 0, 0], frame: 0 },
      maskAlpha: () => 1,
    },
  )
  const zero = [0, 0, 0]
  return run.stMaskKeeps(1, 0, 0, zero, [1, 0, 0], zero, zero, zero)
}

/** A copy's words fading from 40 to 60 m, its bounds centred at its origin. */
const FADING = [0, (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0, 0, 0, 0]

test('the any-hit test cuts a copy inside its fade band as a raster’s cutout test does: measured from the trace’s eye to its bounds', () => {
  const programs = fadingFoliage()
  // A copy whose bounds are centred at its origin, fading from 40 to 60 m (`cutout.test.ts`: kept at
  // 30 m, cut at 55 m, kept at any distance with no fade).
  const fade = (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0
  const copy = (word: number) => [
    new Uint32Array(new Float32Array([0.25]).buffer)[0]!,
    word,
    0,
    0,
    0,
  ]
  assert.deepEqual(
    [
      anyHit(programs, 30, copy(fade)),
      anyHit(programs, 55, copy(fade)),
      anyHit(programs, 5000, copy(0)),
    ],
    [true, false, true],
  )
  // A table that holds no copy word gives every placement none: whole, at any distance.
  assert.equal(anyHit(programs, 55), true)
  // And no word of the table is read for them.
  const unread = new Proxy([], {
    get: (held, key) => {
      if (typeof key === 'string' && /^\d+$/.test(key)) throw new Error(`word ${key} read`)
      return Reflect.get(held, key)
    },
  })
  const run = shaderRun<{ stCopyOf: (placement: number) => number[] }>(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)]),
    ['stCopyOf'],
    { stTable: unread, stParams: { copyWord: NO_INDEX } },
  )
  assert.deepEqual(run.stCopyOf(3), [0, 0])
})

/** A runtime of `roots` whose view distance is `scale`. */
const runtimeOf = (roots: object[], scale = 1) =>
  ({
    layout: { selectionRoots: roots },
    context: { cutViewDistanceScale: scale },
  }) as unknown as WebgpuPagesRuntime

test('a placement’s copy words are its row’s random number, its group’s word in the session’s table and the centre of its bounds; a new table or a copy’s data moves the stamp', () => {
  const group = fadeGroupOf({
    instanceStartCullDistance: 40,
    maxDrawDistance: 60,
  } as ModelInstances)
  const rows = createPlacementRows(3)
  seatInstanceData(rows, 1, 0.25, group)
  seatInstanceData(rows, 2, 0.75, 0)
  const world = new Matrix4().setPosition(100, 0, 0)
  const roots = [undefined, { rows, index: 1 }, { rows, index: 2 }].map((placement) => ({
    placement,
    world,
    localBox: Float64Array.from([0, 0, 0, 2, 4, 6]),
  }))
  const rt = runtimeOf(roots)
  const read = sceneCopiesOf(rt)
  assert.equal(sceneCopiesOf(rt), read, 'one reader a runtime')
  const stamp = [...read.stamp]
  const words = new Uint32Array(roots.length * SCENE_COPY_WORDS),
    floats = new Float32Array(words.buffer)
  roots.forEach((root, rank) => read(root as never, words, floats, rank * SCENE_COPY_WORDS))
  const fades = copyFadesOf(rt)!
  assert.deepEqual([...floats.subarray(0, 5)], [0, 0, 0, 0, 0], 'no copy, no word')
  assert.deepEqual([floats[5], words[6]], [0.25, fades[group]])
  assert.deepEqual(
    [...floats.subarray(7, 10)],
    [1, 2, 3],
    'the centre of its bounds, in its primitive’s space',
  )
  assert.deepEqual([...floats.subarray(10, 15)], [0.75, 0, 0, 0, 0], 'no fade, no centre')
  assert.deepEqual([...read.stamp], stamp, 'nothing moved')
  seatInstanceData(rows, 2, 0.5, 0)
  assert.notDeepEqual([...read.stamp], stamp, 'a copy’s data moved')
  const seated = [...read.stamp]
  ;(rt.context as { cutViewDistanceScale: number }).cutViewDistanceScale = 2
  assert.notEqual(read.stamp[0], seated[0], 'another table at another scale')
})

/** A view of the trace: from the origin, the culling of the reference's defaults. */
const VIEW = {
  eye: [0, 0, 0],
  treeRoot: 0,
  maxIterations: 1,
  skipBackFaceDistance: 0,
  skipTwoSidedDistance: 0,
  skipsTranslucentSections: true,
  excludesSky: true,
  culling: CULLING,
} as const

/** The words the table holds for each placement it has room for: its record, its culling word and its material. */
const PLACEMENT_WORDS = 1 + SCENE_CULL_WORDS + TRACED_MATERIAL_WORDS

test('the copy words of the placements follow their materials once the session draws copies, none before: written when they moved, the cutout revision taken again', (t) => {
  const hold = testHold(t)
  const { device } = fakeDevice()
  const file = fileOf()
  // No copies drawn: no word of them, the parameters naming none.
  const plain = ensureSceneTrace(undefined, device, file, 3, undefined, hold).sceneTrace!
  assert.equal(sceneTraceWords(file, 3).table, 4 + 4 * PLACEMENT_WORDS)
  plain.writeParams(VIEW)
  const P = SCENE_TRACE_PARAMS.at
  assert.equal(words((plain.params as unknown as { data: Uint8Array }).data)[P.copyWord], NO_INDEX)
  // Copies drawn: the trace made again with five words a placement past the materials.
  const trace = ensureSceneTrace(plain, device, file, 3, undefined, hold, true).sceneTrace!
  assert.notEqual(trace, plain)
  trace.writeParams(VIEW)
  const copyWord = 4 + 4 * PLACEMENT_WORDS
  assert.equal(words((trace.params as unknown as { data: Uint8Array }).data)[P.copyWord], copyWord)
  assert.equal(ensureSceneTrace(trace, device, file, 3, undefined, hold).sceneTrace, trace, 'kept')
  let random = 0.5
  const stamp: unknown[] = [1]
  const read = Object.assign(
    (root: { copy?: boolean }, _: Uint32Array, floats: Float32Array, k: number) => {
      if (root.copy) floats[k] = random
    },
    { stamp },
  ) as TracedCopyReader<{ mesh: number; copy?: boolean }>
  // Two roots of no primitive of the file: their records none, their copy words their own.
  const roots = [{ mesh: 1 }, { mesh: 1, copy: true }]
  const table = () =>
    new Float32Array(words((trace.table as unknown as { data: Uint8Array }).data).buffer)
  const revision = trace.cutoutRevision()
  trace.syncPlacements(roots, undefined, roots, undefined, [], read)
  assert.deepEqual([table()[copyWord], table()[copyWord + SCENE_COPY_WORDS]], [0, 0.5])
  assert.ok(trace.cutoutRevision() > revision, 'a copy’s words written')
  const written = trace.cutoutRevision()
  random = 0.25
  trace.syncPlacements(roots, undefined, roots, undefined, [], read)
  assert.equal(
    table()[copyWord + SCENE_COPY_WORDS],
    0.5,
    'nothing read again while the stamp stands',
  )
  stamp[0] = 2
  trace.syncPlacements(roots, undefined, roots, undefined, [], read)
  assert.equal(table()[copyWord + SCENE_COPY_WORDS], 0.25, 'the stamp moved: read again')
  assert.ok(trace.cutoutRevision() > written)
})
