// What a copy of a model's instances carries reaches the scene trace as it reaches a raster, in a
// session that draws copies alone: each placement's copy words (its random number, its fade group's
// word, the centre of the whole copy) in the trace's table — five words a placement past the
// materials once the session draws copies, none before, the parameters as they ever were —, written
// where a rank moved or came; the any-hit test of a mask that reads them cuts a copy inside its fade
// band as a raster's cutout test does, and every module over such a mask names only what it
// declares. A session that draws none casts its rays through the programs it ever had.
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { toHalf } from '../../../../../math/src/float/half.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import { graphRastersOf } from '../../../materials/graph/graphRasters.ts'
import { GRAPH_HEADER } from '../../../materials/table/materialLayout.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { unresolvedNames } from '../../../gpu/core/wgslNames.fixture.ts'
import { createPlacementRows } from '../../../placement/rows/rows.ts'
import { createCopyMoves, noteCopyMoved } from '../../../placement/copyMoves.ts'
import { families } from '../../../session/host/families.ts'
import { seatInstanceData } from '../../../session/world/models/copySeat.ts'
import { fadeGroupOf } from '../../../session/world/models/copyFades.ts'
import type { ModelInstances } from '../../../session/world/models/modelInstances.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { ptFinishProgram, ptTraceProgram } from '../../../modules/pathTracing/kit.fixture.ts'
import { copyFadesOf } from '../../../frame/render/placementTables.ts'
import {
  TRACED_MASK_FLAGS,
  TRACED_MATERIAL_AT as A,
  TRACED_MATERIAL_WORDS,
} from './materialWords.ts'
import { sceneMaskProgramsOf } from './sceneMaskPrograms.ts'
import { sceneMaskWgsl } from './sceneMaskWgsl.ts'
import { sceneTraceWgsl } from './sceneTraceWgsl.ts'
import { sceneCopiesOf } from './sceneCopies.ts'
import { SCENE_COPY_WORDS, type TracedCopyReader } from './sceneCopyWgsl.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { ensureSceneTrace, sceneTraceWords } from './sceneTraceResources.ts'
import {
  SCENE_BLOCKS_HEAD,
  SCENE_BLOCK_WORDS,
  SCENE_CULL_WORDS,
  SCENE_TRACE_PARAMS,
} from './sceneTraceWgsl.ts'
import { CULLING, fileOf, testHold } from './sceneTraceTable.fixture.ts'

await families.modelCopies.load()

/** The cutting programs of a session whose foliage is cut by its copies' fade
 *  (`opacityMask` = `perInstanceFadeAmount`), the session drawing copies or not (`copies`). */
function fadingFoliage(copies = true) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.constant(0, 1, 0))
  graph.output('opacityMask', graph.perInstanceFadeAmount())
  const programs = sceneMaskProgramsOf(graphRastersOf([{ graph }]), copies)
  assert.equal(programs.length, 1)
  return programs
}

test('every module over a mask that reads a copy declares every name it reads: the scene trace’s any-hit test and the path tracer’s', () => {
  const programs = fadingFoliage()
  assert.equal(programs.copies, true)
  const trace = wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)])
  assert.match(
    trace,
    /if\(maskReadsCopy\(m\)\)\{mgInstance=stCopyOf\(placement\);\}return maskGraphValue\(m,/,
  )
  for (const [name, text] of Object.entries({
    trace,
    pathTrace: ptTraceProgram(programs),
    pathTraceCopies: ptTraceProgram(programs, false, true),
    pathFinish: ptFinishProgram(programs),
  }))
    assert.deepEqual(unresolvedNames(text), [], name)
  // A session that draws no copy: the set it ever had, its programs reading no copy word.
  const plainSession = fadingFoliage(false)
  assert.equal(plainSession.copies, undefined)
  assert.doesNotMatch(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, plainSession)]),
    /stCopyOf|maskReadsCopy/,
  )
  // A mask that reads none reads no copy word, in a session that draws copies too.
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  plain.output('opacityMask', plain.sine(plain.time(), 2))
  const none = sceneMaskProgramsOf(graphRastersOf([{ graph: plain }]), true)
  assert.equal(none.copies, undefined)
  assert.doesNotMatch(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, none)]),
    /stCopyOf/,
  )
})

/** The table's words where the placements' records begin, where the cells' words begin (room for
 *  two placements), and where the material words begin: the copy words follow the two's materials. */
const PLACEMENT_WORD = 8,
  CELLS_WORD = 10,
  MATERIAL_WORD = 64,
  COPY_WORD = MATERIAL_WORD + 2 * TRACED_MATERIAL_WORDS

/** The parameters `stCopyOf` finds the copy words by. */
const PARAMS = { materialWord: MATERIAL_WORD, placementWord: PLACEMENT_WORD, cellsWord: CELLS_WORD }

/** `stMaskKeeps` of the program over `programs`, run in JavaScript on placement 1 wearing a surface
 *  cut by its graph at 0.5, whose copy words are `copy`, its world at the eye `metres` behind the
 *  copy along x. */
function anyHit(programs: ReturnType<typeof fadingFoliage>, metres: number, copy: number[]) {
  const words = new Uint32Array(256)
  const material = MATERIAL_WORD + TRACED_MATERIAL_WORDS
  words[material + A.map] = 0
  words[material + A.mask] = TRACED_MASK_FLAGS.masked | TRACED_MASK_FLAGS.graph
  words.set(copy, COPY_WORD + SCENE_COPY_WORDS)
  const run = shaderRun<{ stMaskKeeps: (...args: unknown[]) => boolean }>(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)]),
    ['stMaskKeeps'],
    {
      stTable: words,
      stParams: PARAMS,
      stEyeZ: () => [0, 0, 0, 0],
      worldsWorldAtEye: () => new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -metres, 0, 0, 1]),
      materialAt: () => ({ graph: 1, cut: 0.5 }),
      materialTableRecord: () => [programs[0]!.key, GRAPH_HEADER.mask, 0, 0],
      graphFrame: { clock: [0, 0, 0, 0], eye: [0, 0, 0, 0], before: [0, 0, 0], frame: 0 },
      maskAlpha: () => 1,
    },
  )
  return run.stMaskKeeps(1, 0, 0, [0, 0])
}

test('the any-hit test cuts a copy inside its fade band as a raster’s cutout test does: measured from the trace’s eye to the copy’s centre', () => {
  const programs = fadingFoliage()
  // A copy whose centre is its origin, fading from 40 to 60 m (`cutout.test.ts`: kept at 30 m, cut
  // at 55 m, kept at any distance with no fade).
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
  // A session that draws no copy: its mask reads none — whole at any distance.
  assert.equal(anyHit(fadingFoliage(false), 55, copy(fade)), true)
  // The copy words follow the placements' material words, where the parameters say they begin.
  const table = new Uint32Array(256)
  table[COPY_WORD + 3 * SCENE_COPY_WORDS] = new Uint32Array(new Float32Array([0.25]).buffer)[0]!
  const run = shaderRun<{ stCopyOf: (placement: number) => number[] }>(
    wgslProgram('', [sceneTraceWgsl(1, 0), sceneMaskWgsl(1, 0, programs)]),
    ['stCopyOf'],
    { stTable: table, stParams: PARAMS },
  )
  assert.deepEqual(run.stCopyOf(3), [0.25, 0])
})

/** A runtime of `roots`, drawing copies, whose view distance is `scale`. */
const runtimeOf = (roots: object[], scale = 1) =>
  ({
    layout: { selectionRoots: roots },
    context: { cutViewDistanceScale: scale },
    vis: { drawsCopies: true, copyMoves: createCopyMoves() },
  }) as unknown as WebgpuPagesRuntime

test('a placement’s copy words are its row’s random number, its group’s word in the session’s table and the centre of the whole copy; a new table moves the stamp, a moved copy its rank', () => {
  const group = fadeGroupOf({
    instanceStartCullDistance: 40,
    maxDrawDistance: 60,
  } as ModelInstances)
  const rows = createPlacementRows(3)
  // The whole copy's centre in this mesh's frame, not the centre of the mesh's own box.
  seatInstanceData(rows, 1, 0.25, group, [7, 8, 9])
  seatInstanceData(rows, 2, 0.75, 0, [7, 8, 9])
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
  assert.deepEqual([...floats.subarray(7, 10)], [7, 8, 9], 'the whole copy’s centre')
  assert.deepEqual([...floats.subarray(10, 15)], [0.75, 0, 0, 0, 0], 'no fade, no centre')
  seatInstanceData(rows, 2, 0.5, 0)
  assert.deepEqual([...read.stamp], stamp, 'a copy’s data moves its rank, not the stamp')
  const { copyMoves } = rt.vis
  const since = (mark: number) => {
    const moved = read.moved(mark)!
    return { ranks: moved.ranks.slice(moved.from), mark: moved.reach }
  }
  assert.deepEqual(since(0), { ranks: [], mark: 0 })
  noteCopyMoved(copyMoves, 2)
  assert.deepEqual(since(0), { ranks: [2], mark: 1 })
  assert.deepEqual(since(1), { ranks: [], mark: 1 })
  assert.equal(read.moved(0), read.moved(Infinity), 'moved or not: one answer, none made')
  ;(rt.context as { cutViewDistanceScale: number }).cutViewDistanceScale = 2
  assert.notEqual(read.stamp[0], stamp[0], 'another table at another scale')
  // Past the bound the notes are let go: a mark they held reads none, the table written whole.
  for (let k = 0; k < 1 << 14; k++) noteCopyMoved(copyMoves, 1)
  assert.equal(read.moved(0), undefined)
})

/** A view of the trace: from the origin, the culling of the defaults. */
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

test('the copy words follow the placements’ materials once the session draws copies, none before, the parameters as they were: a rank read where it moved or came, the cutout revision taken again where a word changed', (t) => {
  const hold = testHold(t)
  const { device } = fakeDevice()
  const file = fileOf()
  // No copies drawn: no word of them; the parameters name none, as before a copy was drawn.
  assert.equal('copyWord' in SCENE_TRACE_PARAMS.at, false)
  const plain = ensureSceneTrace(undefined, device, file, 3, undefined, hold).sceneTrace!
  assert.equal(
    sceneTraceWords(file, 3).table,
    4 + 4 * PLACEMENT_WORDS + SCENE_BLOCKS_HEAD + SCENE_BLOCK_WORDS,
  )
  // Copies drawn: the trace made again with five words a placement past the materials.
  const trace = ensureSceneTrace(plain, device, file, 3, undefined, hold, true).sceneTrace!
  assert.notEqual(trace, plain)
  trace.writeParams(VIEW)
  const P = SCENE_TRACE_PARAMS.at,
    params = words((trace.params as unknown as { data: Uint8Array }).data)
  const copyWord =
    params[P.materialWord]! +
    TRACED_MATERIAL_WORDS * (params[P.cellsWord]! - params[P.placementWord]!)
  assert.equal(
    copyWord,
    4 + 4 * PLACEMENT_WORDS + SCENE_BLOCKS_HEAD + SCENE_BLOCK_WORDS,
    'where `stCopyOf` finds them',
  )
  assert.equal(ensureSceneTrace(trace, device, file, 3, undefined, hold).sceneTrace, trace, 'kept')
  const moves: number[] = []
  const randoms = [0, 0.5, 0, 0]
  let reads = 0
  const stamp: unknown[] = [1]
  const read = Object.assign(
    (root: { rank: number }, _: Uint32Array, floats: Float32Array, k: number) => {
      reads++
      floats[k] = randoms[root.rank]!
    },
    {
      stamp,
      moved: (mark: number) => ({ ranks: moves, from: mark, reach: moves.length }),
    },
  ) as TracedCopyReader<{ mesh: number; rank: number }>
  // Roots of no primitive of the file: their records none, their copy words their own.
  const roots = [
    { mesh: 1, rank: 0 },
    { mesh: 1, rank: 1 },
  ]
  const table = () =>
    new Float32Array(words((trace.table as unknown as { data: Uint8Array }).data).buffer)
  const sync = () => trace.syncPlacements(roots, undefined, roots, undefined, [], read)
  const revision = trace.cutoutRevision()
  sync()
  assert.deepEqual([table()[copyWord], table()[copyWord + SCENE_COPY_WORDS]], [0, 0.5])
  assert.ok(trace.cutoutRevision() > revision, 'a copy’s words written')
  let written = trace.cutoutRevision()
  reads = 0
  sync()
  assert.deepEqual([reads, trace.cutoutRevision()], [0, written], 'nothing moved: none read')
  // A rank moved: that rank alone read again.
  randoms[1] = 0.25
  moves.push(1)
  sync()
  assert.deepEqual([reads, table()[copyWord + SCENE_COPY_WORDS]], [1, 0.25])
  assert.ok(trace.cutoutRevision() > written)
  written = trace.cutoutRevision()
  // A rank moved to the words it held: read, and no accumulation restarts.
  moves.push(1)
  sync()
  assert.deepEqual([reads, trace.cutoutRevision()], [2, written], 'the same words: no restart')
  // A root that came: its rank alone read.
  randoms[2] = 0.75
  roots.push({ mesh: 1, rank: 2 })
  sync()
  assert.deepEqual([reads, table()[copyWord + 2 * SCENE_COPY_WORDS]], [3, 0.75])
  // Another stamp: every root read again.
  stamp[0] = 2
  sync()
  assert.equal(reads, 6)
})
