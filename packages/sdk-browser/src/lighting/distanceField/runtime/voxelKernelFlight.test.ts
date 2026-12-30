// Chunks in flight (`createVoxelKernel`, `FLIGHT`): a chunk is sent each image the page submits while voxels remain and fewer than four
// fly, never waiting for the last one's results; the oldest lands once its results came, one an image, in order — where each chunk
// waited for the image's work done and then for its results, a build sent one chunk in three images and spent 7 s of 7.4 waiting
// (#1598). An image takes one chunk sent and one landed at most, each sized to its share (`voxelKernel.test.ts`). An abort with chunks
// in flight frees what the build made and lets their mappings go.
// Mutants (`voxelLine.ts`), each red: `if (depth > 1) continue` removed (each chunk's results awaited in its image); `FLIGHT = 4` as
// `FLIGHT = 1`; the oldest landed while results are there (`if (flight[0]?.came)` as `while (flight[0]?.came)`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DISTANCE_FIELD_KERNEL_WORKGROUP as WORKGROUP } from '../../../../../sdk-core/src/lighting/distanceFieldKernel.ts'
import { createImagePace, createVoxelKernel } from './voxelKernel.ts'
import { device, job, settle } from './voxelKernel.fixture.ts'
import { readbacksLanded } from '../../../gpu/core/readbackLandings.ts'

/** A build of `count` chunks — the first of 64 workgroups, the others the least, a share of none — whose results come back at the image
 *  `dueAt` gives the one each is sent in: per image, the chunks sent and the chunks landed, and the first voxels landed in order. */
async function flightOf(count: number, dueAt: (image: number) => number) {
  const due: { at: number; come: () => void }[] = []
  let image = 0
  const map = () => new Promise<void>((come) => due.push({ at: dueAt(image), come }))
  const { gpu, seen } = device({ map })
  const pace = createImagePace(() => 0)
  const firsts: number[] = []
  const built = createVoxelKernel(gpu, pace)(job(WORKGROUP * (64 + 16 * (count - 1))), (first) =>
    firsts.push(first),
  )
  let ended = false
  void built.then(() => (ended = true))
  await settle()
  const sent: number[] = []
  const landed: number[] = []
  while (!ended && image < 64) {
    image++
    const [submits, lands] = [seen.submits, firsts.length]
    pace.submitted()
    await settle()
    sent.push(seen.submits - submits)
    landed.push(firsts.length - lands)
    // The results due by this image come once its turn was taken.
    for (const result of due.splice(0)) {
      if (result.at <= image) result.come()
      else due.push(result)
    }
    await settle()
  }
  await built
  return { sent, landed, firsts }
}

/** The most chunks in flight after any image of `sent` and `landed`. */
function mostInFlight(sent: number[], landed: number[]) {
  let flying = 0
  let most = 0
  for (let image = 0; image < sent.length; image++) {
    flying += sent[image] - landed[image]
    most = Math.max(most, flying)
  }
  return most
}

test('a chunk goes every image while its elders’ results are two images late, each landed in order the image after they came', async () => {
  const { sent, landed, firsts } = await flightOf(8, (image) => image + 2)
  assert.deepEqual(sent, [1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0], 'one an image till all are sent')
  assert.deepEqual(landed, [0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1], 'one an image from the third')
  assert.deepEqual(
    firsts,
    [0, 64, 80, 96, 112, 128, 144, 160].map((workgroups) => workgroups * WORKGROUP),
  )
})

test('results coming together land one an image, and no more than four chunks fly whatever the results’ delay', async () => {
  const together = await flightOf(8, (image) => Math.max(image + 1, 5))
  assert.ok(
    together.landed.every((count) => count <= 1),
    `${together.landed}`,
  )
  assert.equal(mostInFlight(together.sent, together.landed), 4)
  const late = await flightOf(8, (image) => image + 6)
  assert.deepEqual(late.sent.slice(0, 8), [1, 1, 1, 1, 0, 0, 0, 1], 'four, none till one lands')
  assert.equal(mostInFlight(late.sent, late.landed), 4)
})

test('a build aborted with chunks in flight ends with the abort’s reason and frees what it made', async () => {
  const { gpu, seen } = device({ map: () => new Promise(() => {}) })
  const pace = createImagePace(() => 0)
  const abort = new AbortController()
  const built = createVoxelKernel(gpu, pace, abort.signal)(job(WORKGROUP * 512), () => {})
  await settle()
  for (let image = 0; image < 3; image++) {
    pace.submitted()
    await settle()
  }
  assert.equal(seen.submits, 3, 'three chunks in flight')
  abort.abort(new Error('gone'))
  await assert.rejects(built, /gone/)
  assert.equal(seen.destroyed, 7, 'the scene, the chunk, the points, the values, three read-backs')
})

// Builds in a row (`createVoxelLine`): where each build waited for its last chunks to land and made its resources again, it ended in
// one to three images sending nothing (#1599). Mutants, each red: `if (!jobs.some(unsent)) sending.tell()` removed (the second build is
// asked once the first landed: an image sends nothing); the resources made anew for every build (`if (!chunks || chunks.sceneBytes <
// sceneBytes || chunks.most < asked.most) {` as `if (true) {`: ten freed).
test('a build asked once every voxel of the last one is sent goes the next image, through the same resources, its scene written after the last one’s chunks', async () => {
  const { gpu, seen } = device()
  const pace = createImagePace(() => 0)
  const kernel = createVoxelKernel(gpu, pace)
  const [a, b] = [job(WORKGROUP * 80), job(WORKGROUP * 32)]
  const firsts: [string, number][] = []
  let ended = 0
  const ends = (built: Promise<void>) => void built.then(() => ended++)
  ends(kernel(a, (first) => firsts.push(['a', first])))
  void kernel.sent().then(() => ends(kernel(b, (first) => firsts.push(['b', first]))))
  await settle()
  const submits: number[] = []
  while (ended < 2 && submits.length < 8) {
    pace.submitted()
    await settle()
    submits.push(seen.submits)
  }
  assert.deepEqual(submits, [1, 2, 3, 4, 4], 'a chunk every image, none idle between the builds')
  const at = (name: string, workgroups: number) => [name, workgroups * WORKGROUP]
  assert.deepEqual(firsts, [at('a', 0), at('a', 64), at('b', 0), at('b', 16)], 'each to its own')
  const scene = seen.writes.find(([data]) => data === b.words)
  assert.equal(scene?.[1], 2, 'the second scene written once the first build’s two chunks went')
  assert.equal(
    seen.destroyed,
    5,
    'one scene, chunk, points, values and read-back for both, freed once both landed',
  )
})

// Mutant, red: `if (flight.length) return undefined` removed from `start` (the first build's read-backs destroyed under their mappings:
// it fails).
test('a build its resources do not hold waits for the last one’s chunks to land, then goes through ones made anew', async () => {
  const due: (() => void)[] = []
  const { gpu, seen } = device({ map: () => new Promise<void>((come) => due.push(come)) })
  const pace = createImagePace(() => 0)
  const kernel = createVoxelKernel(gpu, pace)
  const image = async () => {
    pace.submitted()
    await settle()
  }
  const first = kernel(job(WORKGROUP * 80), () => {})
  let second = false
  void kernel.sent().then(() => kernel(job(WORKGROUP * 160), () => {}).then(() => (second = true)))
  await settle()
  await image()
  await image()
  await image()
  assert.equal(seen.submits, 2, 'the first build’s two chunks, the second waiting for them')
  for (const come of due.splice(0)) come()
  await settle()
  await image()
  await image()
  await first
  assert.equal(seen.submits, 3, 'its first chunk once they landed')
  assert.equal(
    seen.destroyed,
    6,
    'the first resources freed: the scene, chunk, points, values, two read-backs',
  )
  for (let more = 0; more < 32 && !second; more++) {
    for (const come of due.splice(0)) come()
    await settle()
    await image()
  }
  assert.equal(second, true, 'the second built')
  assert.equal(seen.submits, 12, 'ten chunks of sixteen workgroups')
})

test('a chunk in flight is a readback a reference capture waits for (`readbacksLanded`)', async () => {
  const due: (() => void)[] = []
  const { gpu } = device({ map: () => new Promise<void>((come) => due.push(come)) })
  const pace = createImagePace(() => 0)
  void createVoxelKernel(gpu, pace)(job(WORKGROUP * 64), () => {})
  await settle()
  pace.submitted()
  await settle()
  assert.ok(due.length > 0, 'a chunk flies')
  let landed = false
  const waited = readbacksLanded(gpu).then(() => (landed = true))
  await settle()
  assert.ok(!landed, 'held while its mapping flies')
  for (const come of due.splice(0)) come()
  await waited
})
