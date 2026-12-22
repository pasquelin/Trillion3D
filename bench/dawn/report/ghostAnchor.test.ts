// A ghost path's anchor: its first, middle and last instants kept, its references held to it before
// any judging — a look or a census moved ends the run by name, with a picture —, a path with none
// said, written with the thresholds where a run sets them, and written again only when asked (#1598).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  anchorInstants,
  holdRunToAnchor,
  holdToAnchor,
  makeAnchor,
  readAnchor,
  rewriteAnchor,
  seenOf,
  writeAnchor,
} from './ghostAnchor.ts'
import { readAnchorAsk } from '../runs/ghostOptions.ts'
import { plantedTree } from '../../../scripts/build/plantedPackage.fixture.ts'

/** An image of the grid's own size, one pixel a cell, every channel `value`. */
const flat = (value: number) => ({
  width: 48,
  height: 32,
  rgba: Uint8Array.from({ length: 48 * 32 * 4 }, (_, i) => (i % 4 === 3 ? 255 : value)),
})
/** The images by name: a reference's look (`ref`) and one with half the scene gone (`half`). */
const images: Record<string, ReturnType<typeof flat>> = { ref: flat(120), half: flat(120) }
images.half.rgba.fill(50, 0, 48 * 16 * 4)
const decode = (image: string) => images[image]

const dir = (t: TestContext) => plantedTree(t, 'anchor-')
const census = { nodes: 12, refused: 0, clusters: 9000 }
const seen = (image: string, drawn = census, refusals: string[] = []) =>
  ['p-f0', 'p-f1', 'p-f2', 'p-f3'].map((shot) => ({ shot, image, census: drawn, refusals }))
const run = (file: string, setsThresholds = false, live = false) => ({
  file,
  page: 'p',
  path: 'walk',
  commit: 'e6f4a9e896aa',
  live,
  setsThresholds,
})

test('an anchor keeps the first, the middle and the last instant', () => {
  assert.deepEqual(anchorInstants(['a', 'b', 'c', 'd', 'e']), ['a', 'c', 'e'])
  assert.deepEqual(anchorInstants(['a', 'b']), ['a', 'b'])
  assert.deepEqual(anchorInstants([]), [])
  const anchor = makeAnchor(run('x'), seen('ref'), decode)
  assert.deepEqual(
    anchor.instants.map(({ shot }) => shot),
    ['p-f0', 'p-f1', 'p-f3'],
  )
  assert.equal(Buffer.from(anchor.instants[0].cells, 'base64').length, 48 * 32 * 3)
})

test('references that look otherwise, or drew another census, end the run by name with a picture', (t) => {
  const at = dir(t)
  const anchor = makeAnchor(run('x'), seen('ref'), decode)
  assert.deepEqual(holdToAnchor(anchor, seen('ref'), { decode }).findings, [])
  const half = holdToAnchor(anchor, seen('half'), { decode, pictures: at })
  assert.equal(half.findings.length, 3)
  assert.match(
    half.findings[0],
    /^p-f0: 50\.0 % of the cells moved past 8 levels, the worst \(0, 0\) by 70; the mean -29\.2 %/,
  )
  assert.ok(existsSync(join(at, 'anchor-p-f0.png')), 'the picture beside the run')
  const fewer = { nodes: 12, refused: 0, clusters: 4000 }
  const drawn = holdToAnchor(anchor, seen('ref', fewer), { decode })
  assert.match(drawn.findings[0], /the census moved: clusters 9000→4000$/)
  assert.deepEqual(
    holdToAnchor(anchor, seen('ref', fewer), { decode, live: true }).findings,
    [],
    'an A/A’s live images, at their own scale, are held by the words no scale moves',
  )
  const gone = holdToAnchor(anchor, seen('ref', { nodes: 11, refused: 0, clusters: 4000 }), {
    decode,
    live: true,
  })
  assert.match(gone.findings[0], /the census moved: nodes 12→11$/, 'by those words too')
})

test("a world that could not draw what the anchor's drew ends the run by name before its look is read", (t) => {
  const file = join(dir(t), 'p-walk.anchor.json')
  const small = ['small box: cut failed']
  // No anchor: anything the world could not draw.
  assert.throws(() => holdRunToAnchor(run(file), seen('ref', census, small), '', decode), {
    message:
      'BENCH_WORLD_REFUSED: the references: the world could not draw one thing the page asked for: small box: cut failed',
  })
  writeAnchor(file, makeAnchor(run(file), seen('ref'), decode))
  for (const live of [false, true])
    assert.throws(
      () =>
        holdRunToAnchor(
          run(file, false, live),
          seen('ref', { ...census, refused: 1 }, small),
          '',
          decode,
        ),
      /^Error: BENCH_WORLD_REFUSED: .*: the world could not draw one thing the anchor's world drew: small box: cut failed$/,
    )
  // An anchor written while the world refused it lets the runs refuse it too, and says so.
  const lines = rewriteAnchor(run(file), seen('ref', { ...census, refused: 1 }, small), '', decode)
  assert.equal(
    lines.at(-1),
    'anchor: WRITTEN WHILE THE WORLD COULD NOT DRAW ONE THING, which the runs held to it may refuse too: small box: cut failed',
  )
  assert.match(
    holdRunToAnchor(run(file), seen('ref', { ...census, refused: 1 }, small), '', decode),
    /hold to/,
  )
})

test('a run holds its images to the anchor, says a path with none, and writes it with the thresholds alone', (t) => {
  const file = join(dir(t), 'p-walk.anchor.json')
  assert.match(holdRunToAnchor(run(file), seen('half'), '', decode), /^anchor: none for p-walk/)
  assert.equal(existsSync(file), false, 'no run writes it but the one that sets the thresholds')
  assert.match(
    holdRunToAnchor(run(file, false, true), seen('half'), '', decode),
    /^anchor: none/,
    'nor an A/A',
  )
  assert.equal(existsSync(file), false)
  assert.match(
    holdRunToAnchor(run(file, true), seen('ref'), '', decode),
    /^anchor: written with the thresholds/,
  )
  assert.equal(readAnchor(file)!.commit, 'e6f4a9e896aa')
  assert.throws(
    () => holdRunToAnchor(run(file, true), seen('half'), '', decode),
    /^Error: BENCH_GHOST_ANCHOR: the references do not look like the anchor .* at 3 of 3 instants:\np-f0: /,
    'an anchor kept is held to, whoever sets the thresholds',
  )
  assert.match(
    holdRunToAnchor(run(file), seen('ref'), '', decode),
    /^anchor: the references hold to .* at 3 instants$/,
  )
  assert.match(holdRunToAnchor(run(file), [], '', decode), /have none of the instants/)
})

test('a change of look is anchored again only when asked, the moves said', (t) => {
  const file = join(dir(t), 'p-walk.anchor.json')
  writeAnchor(file, makeAnchor(run(file), seen('ref'), decode))
  const lines = rewriteAnchor({ ...run(file), commit: 'd84d44d068' }, seen('half'), '', decode)
  assert.deepEqual(lines.slice(0, 2), [
    `anchor: ${file} written from the references of d84d44d068`,
    'anchor: against the one of e6f4a9e896, 3 of 3 instants moved',
  ])
  assert.match(lines[2], /^anchor: moved p-f0: 50\.0 % of the cells/)
  assert.deepEqual(lines.slice(-2), [
    `anchor: p-f3 census ${JSON.stringify(census)}`,
    'anchor: the world refused nothing',
  ])
  assert.deepEqual(
    holdToAnchor(readAnchor(file)!, seen('half'), { decode }).findings,
    [],
    'the new look',
  )
  assert.equal(readAnchorAsk(undefined, 'judged'), false)
  assert.equal(readAnchorAsk('write', 'judged'), true)
  for (const [text, mode] of [
    ['write', 'aa'],
    ['write', 'reference'],
    ['keep', 'judged'],
  ] as const)
    assert.throws(
      () => readAnchorAsk(text, mode),
      /^Error: BENCH_GHOST_ANCHOR: --ghost-anchor write, with --ghost-from/,
    )
})

test('a void reference makes no anchor: none is written with the thresholds, and one asked again keeps the one there (#1710)', (t) => {
  const file = join(dir(t), 'walk.anchor.json')
  const incomplete = 'programs compiling 1 (resolve water)'
  const voids = (from: number) =>
    seenOf(seen('ref').map((one, at) => (at >= from ? { ...one, incomplete } : one)))
  for (const from of [0, 3]) {
    const line = holdRunToAnchor(run(file, true), voids(from), 'pictures', decode)
    assert.match(line, /^anchor: not written, \d of 4 references void: p-f\d: void: programs/)
    assert.equal(existsSync(file), false)
  }
  assert.match(holdRunToAnchor(run(file, true), [], 'pictures', decode), /^anchor: not written, no/)
  writeAnchor(file, makeAnchor(run(file), seen('ref'), decode))
  const kept = readAnchor(file)
  assert.throws(
    () => rewriteAnchor(run(file), voids(3), dir(t), decode),
    /^Error: BENCH_GHOST_ANCHOR: .* not written: 1 of 4 references void/,
  )
  assert.deepEqual(readAnchor(file), kept)
  // A void image is held to nothing: what it misses is no change of look.
  const half = seen('half').map((one) => ({ ...one, incomplete }))
  assert.match(holdRunToAnchor(run(file), half, dir(t), decode), /held to nothing$/)
})
