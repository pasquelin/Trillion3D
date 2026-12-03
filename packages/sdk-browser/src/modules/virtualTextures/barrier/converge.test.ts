import test from 'node:test'
import assert from 'node:assert/strict'
import { MAP_CHOICES, PICK_BLENDS, PICK_TAPS } from '../../../materials/virtual/pickCounts.ts'
import {
  FEEDBACK_EVERY,
  FEEDBACK_MISSING,
  FEEDBACK_STRIDE_BITS,
  FEEDBACK_STRIDE_MASK,
  FEEDBACK_SWAP_SHIFT,
  PICK_SHIFT,
  createWebgpuTileFeedback,
  feedbackStrideOf,
} from '../../../materials/virtual/feedback.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { TILE_REQUEST_WGSL } from '../../../materials/virtual/requestWgsl.ts'
import { SHADE_REQUEST_WGSL } from '../../../visibility/shader/request.ts'
import { blendRequestWgsl } from '../../../blend/requestWgsl.ts'
import {
  convergeBound,
  convergedBefore,
  drainsAgain,
  drawnAtSize,
  texturesConverged,
} from './convergeRules.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'

// A pixel named ONE map, blend level and tap, picked by its position. A sliver of a
// surface — three pixels at the edge of a lamp — named nothing it reads, and the settled image
// read what the pool kept of the run before. A convergence image now runs through every pick of
// every pixel and names the first whose tile the table does not hold at its level.
test('a convergence image names, per pixel, the first of all its picks whose tile is missing', () => {
  const pick = (px: number, choices: number) => [
    px % choices,
    Math.floor(px / choices) & (PICK_BLENDS - 1),
    Math.floor(px / choices / PICK_BLENDS) % PICK_TAPS,
  ]
  for (const choices of [1, MAP_CHOICES, MAP_CHOICES + 1])
    for (const px of [0, 7, 1280 + 719]) {
      const named = new Set<string>()
      for (let turn = 0; turn < choices * PICK_BLENDS * PICK_TAPS; turn++)
        named.add(pick(px + turn, choices).join())
      assert.equal(named.size, choices * PICK_BLENDS * PICK_TAPS, `pixel ${px}, ${choices} maps`)
    }
  assert.match(wgslSource(TILE_REQUEST_WGSL), /const PICK_TURNS:u32=6u;/)
  assert.match(
    wgslSource(TILE_REQUEST_WGSL),
    /fn everyPick\(pos:vec2f,choices:u32,turn:u32\)[^\n]*pickOf\(u32\(pos\.x\)\+u32\(pos\.y\)\+turn,choices\)/,
  )
  assert.match(
    wgslSource(TILE_REQUEST_WGSL),
    /if\(missing&&word!=0u&&tileEntryLevel\(word\)==level\)\{return 0u;\}/,
  )
  for (const [name, text, choices] of [
    ['shade', wgslSource(SHADE_REQUEST_WGSL), 'choices'],
    ['blend', wgslSource(blendRequestWgsl(false)), 'choices'],
    ['lobed blend', wgslSource(blendRequestWgsl(true)), 'choices'],
  ]) {
    const loop = new RegExp(
      `if\\(feedbackMissing\\([^)]*,uni\\.feedback\\)\\)\\{\\n  for\\(var turn=0u;turn<${choices}\\*PICK_TURNS;turn\\+\\+\\)\\{\\n` +
        `   let rank=\\w+\\([^;]*everyPick\\([^;]*,${choices},turn\\),true,[^;]*;\\n   if\\(rank!=0u\\)\\{return rank;\\}`,
    )
    assert.match(text, loop, `${name}: every pick, the first missing`)
    assert.match(
      text,
      /requestPick\([^;]*,uni\.feedback\),false,/,
      `${name}: its own pick otherwise`,
    )
  }
})

// The barrier must not converge at one jitter phase only: the images after it draw the others,
// whose slivers name other tiles. A capture's barrier converges a whole round of phases.
test("a capture's convergence stops on a quiet round of the jitter phases", () => {
  assert.equal(texturesConverged(7, 8, 0, false), false, 'a phase not yet heard')
  assert.equal(texturesConverged(8, 8, 0, false), true)
  assert.equal(texturesConverged(8, 8, 2, true), false, 'a level still read is waited for')
  assert.equal(texturesConverged(1, 1, 0, false), false, 'no accumulation: one row of two heard')
  assert.equal(texturesConverged(2, 1, 0, false), true, 'no accumulation: two quiet images')
})

// A round of the jitter phases outnumbers the 64 turns at a low render scale (8 per
// (display / render)²): a barrier whose last tile landed late never had a whole quiet round left.
test('a convergence always has room for a quiet round after a tile served on its last turn', () => {
  for (const phases of [1, 8, 32, 128]) {
    const last = convergeBound(1) - 3
    let closed = -1
    for (let image = last + 1, quiet = 1; image < convergeBound(phases); image++, quiet++)
      if (texturesConverged(quiet, phases, 0, false)) {
        closed = image
        break
      }
    assert.ok(closed > last, `${phases} phases: a quiet round closes`)
  }
})

// A barrier finds its pose converged when the view still holds, as its final image, the image right
// after its last convergence, no seat served a tile since and it asks no jitter phase more; an
// image of the view drawn since at another size in the targets is no image of that convergence.
test('a barrier finds converged the pose its view converged and holds since, and no other', () => {
  const was = { image: 40, served: 7, phases: 8, width: 64, height: 32 },
    held = { final: true, anchor: 40 }
  assert.equal(convergedBefore(was, held, 7, 8), true, 'held on the final image after it')
  assert.equal(convergedBefore(was, held, 7, 1), true, 'a wait for pages asks fewer phases')
  assert.equal(convergedBefore(undefined, held, 7, 1), false, 'never converged: all to hear')
  const voided = { final: false, anchor: 40 },
    later = { final: true, anchor: 43 }
  assert.equal(convergedBefore(was, voided, 7, 8), false, 'an image drawn since voided it')
  assert.equal(convergedBefore(was, later, 7, 8), false, 'its final image came after others')
  assert.equal(convergedBefore(was, held, 8, 8), false, 'a tile served since, on any seat')
  assert.equal(convergedBefore(was, held, 7, 16), false, 'a capture asks phases not heard')
  assert.equal(drawnAtSize(was, [64, 32]), true, 'drawn at its size')
  assert.equal(drawnAtSize(was, [48, 32]), false, 'a render scale moved, no revision said')
  assert.equal(drawnAtSize(was, [64, 24]), false)
})

// Casters that land after the drain's last image changed nothing a shadow map saw. The
// barrier ended there, and their pages were drawn again during the still average, as each
// session's streaming happened to time them. A landing after the last image now draws one more.
test('a page made resident after the last drain image draws one more image', () => {
  const settled = () => false
  assert.equal(drainsAgain(7, 7, settled), false, 'nothing moved: the drain ends')
  assert.equal(drainsAgain(7, 8, settled), true, 'a landing no map saw: one more')
  assert.equal(
    drainsAgain(7, 7, () => true),
    true,
    'shadows unsettled: one more',
  )
})

// A convergence image named, on every pixel, the first missing pick: a pixel never posted the
// resident tiles it reads, so a surface whose normal tile was missing everywhere left its base
// tile unstamped (`../../../materials/virtual/stampWgsl.ts`), and the GPU's queue gave it up while the image read it. The
// asking rows now alternate with rows that post their own read, swapping each image.
test('a convergence image asks the missing picks on every other row and posts the read on the others', () => {
  assert.ok(
    wgslSource(TILE_REQUEST_WGSL).includes(
      `fn feedbackMissing(p:vec2f,word:u32)->bool{return (word&${FEEDBACK_EVERY | FEEDBACK_MISSING}u)!=0u&&(((u32(p.y)/feedbackStride(word))+feedbackSwap(word))&1u)==0u;}`,
    ),
  )
  assert.ok(
    wgslSource(TILE_REQUEST_WGSL).includes(
      `fn feedbackSwap(word:u32)->u32{return word>>select(${PICK_SHIFT}u,${FEEDBACK_SWAP_SHIFT}u,feedbackEvery(word));}`,
    ),
  )
  // The shaders' rule, mirrored: does pixel row `y` of image word `word` ask, or post its read.
  const asks = (y: number, word: number) => {
    const stride = feedbackStrideOf(word),
      swap = word >>> (stride === 1 ? FEEDBACK_SWAP_SHIFT : PICK_SHIFT)
    return (
      (word & (FEEDBACK_EVERY | FEEDBACK_MISSING)) !== 0 &&
      ((Math.floor(y / stride) + swap) & 1) === 0
    )
  }
  const choices = MAP_CHOICES + 1
  // The words the images really carry: the phase is spread over the square, and the word's lowest
  // bit flips once in 128 images. A barrier of a few images asked on the same rows all along.
  const feedback = createWebgpuTileFeedback(fakeDevice().device, 4)
  /** The row of the first square where word `word` speaks. */
  const speaking = (word: number) => (word >>> FEEDBACK_STRIDE_BITS) & FEEDBACK_STRIDE_MASK
  const firstRound: boolean[] = []
  for (let image = 0; image < 2 * FEEDBACK_EVERY; image++) {
    const phase = image % FEEDBACK_EVERY
    const word = feedback.phaseWord(true)
    const verified = feedback.phaseWord(false, true)
    const row = speaking(verified)
    assert.equal(asks(row, feedback.phaseWord(false)), false, 'an ordinary image reads')
    assert.notEqual(asks(row, verified), asks(row + 16, verified), 'one speaking row in two asks')
    // A pixel speaks once a round: the next round, the same pixel of the same phase does the other.
    if (image < FEEDBACK_EVERY) firstRound[phase] = asks(row, verified)
    else assert.notEqual(asks(row, verified), firstRound[phase], `image ${image}: it swapped`)
    feedback.submitted()
    const next = feedback.phaseWord(true)
    // A block where every pixel misses a pick: the reading rows post every map of the block.
    const read = new Set<number>()
    for (let y = 0; y < 2; y++)
      for (let x = 0; x < choices; x++) if (!asks(y, word)) read.add((x + y + 3) % choices)
    assert.equal(read.size, choices, `image ${image}: every map of the block is read and stamped`)
    for (let y = 0; y < 2; y++)
      assert.notEqual(asks(y, word), asks(y, next), `row ${y} asks one image in two`)
  }
})
