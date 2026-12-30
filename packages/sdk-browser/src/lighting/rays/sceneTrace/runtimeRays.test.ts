import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAY_TRACING_FLAG_MASKED,
  RAY_TRACING_FLAG_SKY,
  RAY_TRACING_FLAG_TRANSLUCENT,
  RAY_TRACING_FLAG_TWO_SIDED,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { rayTracingTreeOf } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { askRayTracing, hasRayTracing, rayTracingLanding, rayTracingOf } from './runtimeRays.ts'
import { surfaceWritten } from '../../../geometry/pages/surfaceWrites.ts'

const tree = rayTracingTreeOf([0, 0, 0, 1, 0, 0, 0, 1, 0], [0, 1, 2])!
const surface = (side: string, transparent = false) => ({
  side,
  alphaTest: 0,
  transparent,
  version: 0,
})
/** `worn` written in place, as its owner writes a surface record (`surfaceWritten`). */
const written = (worn: ReturnType<typeof surface>) => surfaceWritten(worn as never)
const root = (mesh: number, rayTracing: typeof tree | undefined, worn = surface('front')) => ({
  mesh,
  primitive: 0,
  rayTracing,
  worn: { surface: worn },
})
const scene = (roots: object[], file?: RayTracing) =>
  ({ context: { rayTracing: file }, layout: { selectionRoots: roots } }) as unknown as Parameters<
    typeof rayTracingOf
  >[0]

test('a scene with neither a file nor a run-time tree has no structure', () => {
  assert.equal(rayTracingOf(scene([root(0, undefined)])), undefined)
})

// #1867: a tree that deforms is in the scene the rays are cast through, its deformation in the scene's table: the trace moves its
// triangles by the placement's pose. Mutant: the gate of before, which left it out.
test('a run-time tree that deforms is in the scene the rays are cast through, with its deformation', () => {
  const corners = new Uint32Array(3 * 3)
  const deformed = {
    ...tree,
    deformation: {
      influences: 0,
      targets: 1,
      verticesAt: 0,
      movesAt: 0,
      nodesAt: 0,
      sets: 1,
      nodeSets: new Uint32Array(0),
      words: corners,
      balls: new Float32Array(0),
    },
  }
  const rt = scene([root(4, deformed)])
  assert.equal(hasRayTracing(rt), true)
  const made = rayTracingOf(rt)!
  assert.equal(made.byPrimitive.get(4)?.get(0), 0)
  assert.ok(made.deformations, 'its deformation in the table')
})

test('a run-time primitive is a record of its mesh, flagged as the material that places it', () => {
  const rt = scene([root(4, tree, surface('double', true))])
  const made = rayTracingOf(rt)!
  assert.equal(made.byPrimitive.get(4)?.get(0), 0)
  assert.ok((made.records[2] & RAY_TRACING_FLAG_TWO_SIDED) !== 0)
  assert.ok((made.records[2] & RAY_TRACING_FLAG_TRANSLUCENT) !== 0)
})

test('the placements of one primitive are one record, and the structure is the same object until the trees change', () => {
  const roots = [root(4, tree), root(4, tree)]
  const rt = scene(roots)
  const made = rayTracingOf(rt)!
  assert.equal(made.records.length, 16)
  assert.equal(rayTracingOf(rt), made)
  roots.push(root(5, rayTracingTreeOf([0, 0, 0, 2, 0, 0, 0, 2, 0], [0, 1, 2])!))
  const grown = rayTracingOf(rt)!
  assert.notEqual(grown, made)
  assert.equal(grown.records.length, 32)
})

test("a material's flag changed is a structure made again, not the one held", () => {
  const worn = surface('front')
  const rt = scene([root(4, tree, worn)])
  const made = rayTracingOf(rt)!
  assert.equal(made.records[2] & RAY_TRACING_FLAG_TWO_SIDED, 0)
  worn.side = 'double'
  written(worn)
  const changed = rayTracingOf(rt)!
  assert.notEqual(changed, made)
  assert.ok((changed.records[2] & RAY_TRACING_FLAG_TWO_SIDED) !== 0)
  worn.transparent = true
  written(worn)
  assert.ok((rayTracingOf(rt)!.records[2] & RAY_TRACING_FLAG_TRANSLUCENT) !== 0)
  worn.alphaTest = 0.5
  written(worn)
  assert.ok((rayTracingOf(rt)!.records[2] & RAY_TRACING_FLAG_MASKED) !== 0)
})

test('the roots are walked again only where a tree or its flags may have moved: a root appended, one let go, a surface written', () => {
  let reads = 0
  const worn = surface('front')
  const counted = () =>
    Object.defineProperty(root(4, tree, worn), 'worn', { get: () => (reads++, { surface: worn }) })
  const roots = [counted(), counted()]
  const rt = scene(roots)
  const layout = rt.layout as { rootsLeft?: number }
  const made = rayTracingOf(rt)!
  const walked = reads
  assert.equal(rayTracingOf(rt), made)
  assert.equal(reads, walked, 'asked again, nothing moved: no root read')
  written(worn)
  assert.equal(rayTracingOf(rt), made, 'a write that moves no flag: the same structure')
  assert.ok(reads > walked, 'read again for a surface written')
  const afterWrite = reads
  layout.rootsLeft = 1
  rayTracingOf(rt)
  assert.ok(reads > afterWrite, 'read again for a root let go')
  const afterLeft = reads
  roots.push(counted())
  rayTracingOf(rt)
  assert.ok(reads > afterLeft, 'read again for a root appended')
})

// A compaction that lets roots go and an adoption that joins as many in the same step: the list,
// its count and the roots let go read as they did, its roots others.
test('a list compacted in place holds other roots at the same count: the structure is made again', () => {
  const roots = [root(4, tree, surface('front'))]
  const rt = scene(roots)
  const layout = rt.layout as { ranksEpoch: number }
  layout.ranksEpoch = 0
  const made = rayTracingOf(rt)!
  roots[0] = root(4, tree, surface('double'))
  layout.ranksEpoch++
  const again = rayTracingOf(rt)!
  assert.notEqual(again, made)
  assert.ok(
    (again.records[2] & RAY_TRACING_FLAG_TWO_SIDED) !== 0,
    'the flags of the root now there',
  )
})

/** The flags of the primitive placed by a root of the tree for each material of `worn`. */
const flags = (...worn: Parameters<typeof root>[2][]) =>
  rayTracingOf(scene(worn.map((w) => root(4, tree, w))))!.records[2]

test('a primitive placed by two materials is double-sided and masked where one is, translucent where both are', () => {
  const [a, b] = [surface('front', true), surface('double', true)]
  assert.ok((flags(a, b) & RAY_TRACING_FLAG_TWO_SIDED) !== 0)
  assert.ok((flags(a, b) & RAY_TRACING_FLAG_TRANSLUCENT) !== 0)
  assert.equal(flags(a, surface('front')) & RAY_TRACING_FLAG_TRANSLUCENT, 0)
})

test('a primitive is flagged sky where every material that places it is a sky material', () => {
  const sky = { ...surface('front'), sky: true }
  assert.equal(flags(sky, sky) & RAY_TRACING_FLAG_SKY, RAY_TRACING_FLAG_SKY)
  assert.equal(flags(sky, surface('front')) & RAY_TRACING_FLAG_SKY, 0)
})

test('the roots read once are never walked again: a scene asked at each image reads only the roots appended since', () => {
  let reads = 0
  const counted = (rayTracing: typeof tree | undefined) =>
    Object.defineProperty(root(4, rayTracing), 'rayTracing', {
      get: () => (reads++, rayTracing),
    })
  const roots = [counted(undefined), counted(undefined)]
  const rt = scene(roots)
  assert.equal(hasRayTracing(rt), false)
  assert.equal(hasRayTracing(rt), false)
  assert.equal(reads, 2, 'the second ask reads no root')
  roots.push(counted(tree))
  assert.equal(hasRayTracing(rt), true, 'a root appended that places a tree is read')
  assert.equal(reads, 3)
  roots.push(counted(undefined))
  assert.equal(hasRayTracing(rt), true)
  assert.equal(reads, 3, 'a list that places one is not walked again')
  assert.equal(hasRayTracing(scene(roots.slice(0, 2))), false, 'a list made anew is read anew')
  assert.equal(reads, 5)
})

// A compaction moves the roots down over those let go, in place, a grown cut appended in the same
// step: the list fell below the roots read, which named other roots than it holds now.
test('a list compacted in place is read again from its first root: a tree moved below the roots read is seen, one let go is not', () => {
  const rt = scene([root(4, undefined), root(5, undefined), root(6, undefined)])
  const layout = rt.layout as { selectionRoots: object[]; ranksEpoch: number }
  layout.ranksEpoch = 0
  assert.equal(hasRayTracing(rt), false)
  // Two roots let go, a root of the grown cut that places a tree appended: two roots where three were read.
  layout.selectionRoots.splice(0, 2)
  layout.selectionRoots.push(root(7, tree))
  layout.ranksEpoch++
  assert.equal(hasRayTracing(rt), true, 'the tree landed below the roots read')
  // The root that placed it let go in turn: none places one.
  layout.selectionRoots.splice(1, 1)
  layout.ranksEpoch++
  assert.equal(hasRayTracing(rt), false, 'the tree let go')
})

type Asked = Parameters<typeof askRayTracing>[0] & Parameters<typeof rayTracingOf>[0]

/** A runtime whose file `read` reads, placing `roots`, and what it was told. */
function asking(read: () => Promise<RayTracing>, roots: object[] = []) {
  const woken: number[] = [],
    failures: string[] = []
  let reads = 0
  const rt = {
    context: { rayTracingFile: () => (reads++, read()) },
    layout: { selectionRoots: roots },
    signal: new AbortController().signal,
    run: { gate: { resourcesChanged: (cause: number) => woken.push(cause) } },
    diag: { diagnosticFailure: (phase: string) => failures.push(phase) },
  } as unknown as Asked
  return { rt, woken, failures, reads: () => reads }
}

test('the file is read when an image asks, once, and then joins the scene and wakes a held image', async () => {
  const file = { records: new Uint32Array(0) } as unknown as RayTracing
  const { rt, woken, reads } = asking(() => Promise.resolve(file))
  assert.equal(reads(), 0, 'nothing is read before an image asks')
  assert.ok(hasRayTracing(rt), 'the scene has them, read or not')
  assert.equal(rayTracingOf(rt), undefined)
  assert.equal(rayTracingLanding(rt), undefined, 'no read to wait for before one is asked')
  askRayTracing(rt)
  askRayTracing(rt)
  assert.equal(rayTracingOf(rt), undefined, 'until it lands, the rays have no structure')
  await rayTracingLanding(rt)
  assert.equal(reads(), 1)
  assert.equal(rayTracingOf(rt), file)
  assert.ok(hasRayTracing(rt))
  assert.equal(rayTracingLanding(rt), undefined)
  assert.deepEqual(woken, [CAUSE.rayTracing])
})

test('the run-time trees wait for the file being read, and are the structure alone if its read fails', async () => {
  const { rt, failures, reads } = asking(
    () => Promise.reject(new Error('refused')),
    [root(4, tree)],
  )
  assert.equal(
    rayTracingOf(rt),
    undefined,
    'no trace is made to be thrown away when the file lands',
  )
  askRayTracing(rt)
  await rayTracingLanding(rt)
  askRayTracing(rt)
  assert.equal(reads(), 1, 'never asked again')
  assert.deepEqual(failures, ['ray-tracing-load-failed'])
  assert.ok(rayTracingOf(rt)!.records.length > 0)
  assert.ok(hasRayTracing(rt))
})

test('a read that fails leaves a scene with no tree without structures, and a cache with no reader asks nothing', async () => {
  const { rt, woken } = asking(() => Promise.reject(new Error('refused')))
  askRayTracing(rt)
  await rayTracingLanding(rt)
  assert.deepEqual(woken, [CAUSE.rayTracing], 'a held image shows the scene without them')
  assert.equal(hasRayTracing(rt), false)
  const none = { context: {}, layout: { selectionRoots: [] } } as unknown as Asked
  askRayTracing(none)
  assert.equal(none.context.rayTracingRead, undefined)
  assert.equal(hasRayTracing(none), false)
})

test('a session closed while the file is read wakes nothing', async () => {
  const closed = new AbortController()
  const { rt, woken } = asking(() => Promise.resolve({} as RayTracing))
  ;(rt as { signal: AbortSignal }).signal = closed.signal
  askRayTracing(rt)
  closed.abort()
  await rayTracingLanding(rt)
  assert.deepEqual(woken, [])
})
