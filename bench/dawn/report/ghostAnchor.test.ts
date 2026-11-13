// A ghost path's anchor: its first, middle and last instants kept, its references held to it before
// any judging — a look or a census moved ends the run by name, with a picture —, a path with none
// said, written with the thresholds where a run sets them, and written again only when asked (#1598).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { anchorInstants, holdRunToAnchor, holdToAnchor, makeAnchor, readAnchor, rewriteAnchor, writeAnchor } from './ghostAnchor.ts'
import { readAnchorAsk } from '../runs/ghostOptions.ts'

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

const dir = (t: TestContext) => {
  const at = mkdtempSync(join(tmpdir(), 'anchor-'))
  t.after(() => rmSync(at, { recursive: true, force: true }))
  return at
}
const census = { objects: 12, clusters: 9000 }
const seen = (image: string, drawn = census) =>
  ['p-f0', 'p-f1', 'p-f2', 'p-f3'].map((shot) => ({ shot, image, census: drawn }))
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
  assert.deepEqual(anchor.instants.map(({ shot }) => shot), ['p-f0', 'p-f1', 'p-f3'])
  assert.equal(Buffer.from(anchor.instants[0].cells, 'base64').length, 48 * 32 * 3)
})

test('references that look otherwise, or drew another census, end the run by name with a picture', (t) => {
  const at = dir(t)
  const anchor = makeAnchor(run('x'), seen('ref'), decode)
  assert.deepEqual(holdToAnchor(anchor, seen('ref'), { decode }).findings, [])
  const half = holdToAnchor(anchor, seen('half'), { decode, pictures: at })
  assert.equal(half.findings.length, 3)
  assert.match(half.findings[0], /^p-f0: 50\.0 % of the cells moved past 8 levels, the worst \(0, 0\) by 70; the mean -29\.2 %/)
  assert.ok(existsSync(join(at, 'anchor-p-f0.png')), 'the picture beside the run')
  const drawn = holdToAnchor(anchor, seen('ref', { objects: 12, clusters: 4000 }), { decode })
  assert.match(drawn.findings[0], /the census moved: clusters 9000→4000$/)
  assert.deepEqual(
    holdToAnchor(anchor, seen('ref', { objects: 12, clusters: 4000 }), { decode, census: false }).findings,
    [],
    'an A/A’s live images are held by their look alone',
  )
})

test('a run holds its images to the anchor, says a path with none, and writes it with the thresholds alone', (t) => {
  const file = join(dir(t), 'p-walk.anchor.json')
  assert.match(holdRunToAnchor(run(file), seen('half'), '', decode), /^anchor: none for p-walk/)
  assert.equal(existsSync(file), false, 'no run writes it but the one that sets the thresholds')
  assert.match(holdRunToAnchor(run(file, false, true), seen('half'), '', decode), /^anchor: none/, 'nor an A/A')
  assert.equal(existsSync(file), false)
  assert.match(holdRunToAnchor(run(file, true), seen('ref'), '', decode), /^anchor: written with the thresholds/)
  assert.equal(readAnchor(file)!.commit, 'e6f4a9e896aa')
  assert.throws(
    () => holdRunToAnchor(run(file, true), seen('half'), '', decode),
    /^Error: BENCH_GHOST_ANCHOR: the references do not look like the anchor .* at 3 of 3 instants:\np-f0: /,
    'an anchor kept is held to, whoever sets the thresholds',
  )
  assert.match(holdRunToAnchor(run(file), seen('ref'), '', decode), /^anchor: the references hold to .* at 3 instants$/)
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
  assert.equal(lines.at(-1), `anchor: p-f3 census ${JSON.stringify(census)}`)
  assert.deepEqual(holdToAnchor(readAnchor(file)!, seen('half'), { decode }).findings, [], 'the new look')
  assert.equal(readAnchorAsk(undefined, 'judged'), false)
  assert.equal(readAnchorAsk('write', 'judged'), true)
  for (const [text, mode] of [['write', 'aa'], ['write', 'reference'], ['keep', 'judged']] as const)
    assert.throws(() => readAnchorAsk(text, mode), /^Error: BENCH_GHOST_ANCHOR: --ghost-anchor write, with --ghost-from/)
})
