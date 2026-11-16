// The wavefront contact shadow's scan (`bendWgsl.ts`, `bendMeet`), run as shipped (`bendKernel.fixture`): a ray goes over the entries
// a block of eight at a time, testing the block's range (`bendBlock`) before its entries, and answers what the whole list answers entry
// by entry on the same entries, whatever they hold — a block whose range leaves the ray out holds no entry that stops it.
//
//   node --test packages/sdk-browser/src/lighting/contactShadow/bendBlocks.test.ts
//
// Mutants (not run), each red here, in packages/sdk-browser/src/lighting/contactShadow/bendWgsl.ts:
//   a block's least by its greatest: sed -E -i '' 's/least=min\(least,range\.x\);/least=max(least,range.x);/' <file>
//   the block after the entry's:     sed -E -i '' 's/bendBlockRange\[\(entry\/\$\{BLOCK\}u\)/bendBlockRange[(entry\/${BLOCK}u+1u)/' <file>
//   a block's steps one past it:     sed -E -i '' 's/s\+\$\{BLOCK - 1\}u-\(entry&/s+${BLOCK}u-(entry\&/' <file>
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../../../math/src/sequence/lists.ts'
import { mulberry32 } from '../../../../../math/src/sequence/random.ts'
import { ALONG, G, HELD, kernel, meets, span } from './bendKernel.fixture.ts'

/** The step at which the ray `ray` of lane `lane` first meets an entry of `range` among steps 64·`chunk` + 1 to 64·`chunk` + 64, up to
 *  `last`, every entry tested in order: the whole list's answer. */
function wholeList(range: number[][], lane: number, chunk: number, ray: number, last: number) {
  const first = 64 * chunk + 1
  for (let s = first; s <= Math.min(first + 63, last); s++) {
    const [from, to] = range[(lane + s) % HELD]!
    if (from! <= ray && ray < to!) return s
  }
  return 0
}

test('a ray tested a block at a time meets the entry the whole list meets, whatever the entries hold', () => {
  const k = kernel(() => 0)
  const random = mulberry32(1598)
  const queries = 8000
  let met = 0
  for (let trial = 0; trial < queries / 40; trial++) {
    // Entries that stop a narrow or a wide range of rays, or none (the kernel's bounds of an entry that stops nothing).
    const none = random()
    for (let slot = 0; slot < HELD; slot++) {
      const from = random() * 2
      k.bendRange[slot] = random() < none ? [1e30, -1e30] : [from, from + random() * random() * 0.5]
    }
    for (let block = 0; block < HELD / 8; block++) k.bendBlock(block)
    for (let query = 0; query < 40; query++) {
      const lane = Math.floor(random() * 64)
      const chunk = random() < 0.7 ? 0 : 1
      const last = Math.floor(random() * 150)
      const ray = random() * 2.5
      const step = k.bendMeet(lane, chunk, ray, last)
      assert.equal(
        step,
        wholeList(k.bendRange, lane, chunk, ray, last),
        `trial ${trial}, lane ${lane}`,
      )
      if (step > 0) met++
    }
  }
  assert.ok(met > queries / 8 && met < queries - queries / 8, `${met} of ${queries} met`)
})

test('on a line the kernel bounds, every lane meets what the whole list meets', () => {
  // A ground the rays rise off, a box 0.8 % in front of it over columns 30 to 37, a ramp from column 90 on.
  const box = (x: number) => (x >= 30 && x < 38 ? 0.008 : 0)
  const ramp = (x: number) => (x >= 90 ? 0.02 * (x - 89.5) : 0)
  const k = kernel((x) => (ALONG + x) * G * (1 - 1e-4 * x + box(x) + ramp(x)))
  const lanes = span(0, 63)
  const all: number[] = []
  for (const last of [8, 40, 64]) {
    const steps = meets(k, [0.5, 20.5], [1, 0], true, lanes, last)
    const rays = lanes.map((lane) => k.bendSurface[lane]! / (ALONG + lane))
    assert.deepEqual(
      steps,
      lanes.map((lane) => wholeList(k.bendRange, lane, 0, rays[lane]!, last)),
    )
    appendAll(all, steps)
  }
  // Rays met and rays lit both (at a reach of 64 every lane meets the box or the ramp; at 8 most meet nothing).
  assert.ok(all.some((step) => step > 0) && all.some((step) => step === 0))
})
