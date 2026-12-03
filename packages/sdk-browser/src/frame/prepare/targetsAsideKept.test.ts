// #1576: after the first image, targets the device answers late or refuses never hold the image: those in place stay drawn into, the
// refusal said and asked again after its wait, the funding of a new size the view's grant made aside.
import test from 'node:test'
import assert from 'node:assert/strict'
import { renderAllocation } from '../scale/renderScaleOption.ts'
import { asidePending } from './targetsAside.ts'
import { refusalNow } from '../../gpu/core/refusal.ts'
import { startGrant } from '../../gpu/core/errorScope.ts'
import { madeTextureBytes } from '../../gpu/core/textureBytes.ts'
import { frameSizeOf, type FrameSize } from '../backend/state/renderScale.ts'
import { frameExtraBytes, frameTargetAllocation } from './targetAllocation.ts'
import { level0LayerBytes, pyramidHeldBytes } from '../../visibility/hiz/gpu/pyramid.ts'
import { ASKED, DISPLAY, HDR, session } from './targetsAside.fixture.ts'

test('targets refused aside keep those in place: said, drawn in, the size stepped down and swapped in, none held (#1576)', async () => {
  const s = await session(1)
  try {
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const held: boolean[] = [],
      drawnIn: number[] = []
    await s.frames(6, (asked) => {
      held.push(asked || s.rt.run.heldEmpty)
      drawnIn.push(s.rt.gpu.allocatedSize[0])
    })
    assert.deepEqual(held, [false, false, false, false, false, false], 'no frame held')
    const refused = s.said('frame-targets-refused')
    assert.equal(refused.length, 1, 'the refusal said, once')
    assert.equal(refused[0]?.context.renderWidth, ASKED)
    assert.equal(s.said('render-scale-capped').length, 1, 'the scale steps down')
    const stepped = renderAllocation(DISPLAY[0], 0.625)
    assert.equal(drawnIn[0], DISPLAY[0], 'drawn in those in place while asked')
    assert.deepEqual(
      [...new Set(drawnIn)],
      [DISPLAY[0], stepped],
      'in those in place till the size stepped down is swapped in',
    )
    assert.equal(s.live(HDR).length, 2, 'the two lit images of one set')
  } finally {
    await s.dispose()
  }
})

test('targets refused aside at a scale that cannot step down keep those in place, asked again after their wait alone (#1576)', async () => {
  const s = await session(Infinity)
  try {
    // Fixed bounds: no eighth below them to step down to.
    s.rt.views.main.scale.set({ min: 0.75, max: 0.75 })
    const held: boolean[] = [],
      drawnIn: number[] = []
    await s.frames(5, (asked) => {
      held.push(asked || s.rt.run.heldEmpty)
      drawnIn.push(s.rt.gpu.allocatedSize[0])
    })
    assert.deepEqual(held, [false, false, false, false, false], 'no frame held')
    assert.deepEqual(drawnIn, Array(5).fill(DISPLAY[0]), 'drawn in those in place')
    assert.equal(s.said('frame-targets-refused').length, 1, 'said once, not asked every frame')
    assert.equal(s.said('render-scale-capped').length, 0, 'no step down')
    const grant = s.rt.gpu.targetGrant
    assert.ok(grant?.mode === 'aside' && grant.retryAt !== undefined, 'the refusal waits aside')
  } finally {
    await s.dispose()
  }
})

// A refusal's wait is its size's alone: another size asked meanwhile — the page fixes another scale — is asked at once.
test('a size asked while another waits out its refusal is asked at once, never after that wait (#1576)', async () => {
  const s = await session(Infinity)
  try {
    s.rt.views.main.scale.set({ min: 0.75, max: 0.75 })
    await s.frames(3)
    const grant = s.rt.gpu.targetGrant
    assert.ok(grant?.mode === 'aside' && grant.retryAt !== undefined, 'the refusal waits aside')
    const wait = Math.round(grant.retryAt! - refusalNow())
    s.rt.views.main.scale.set({ min: 0.5, max: 0.5 })
    const held: boolean[] = []
    await s.frames(3, (asked) => held.push(asked || s.rt.run.heldEmpty))
    assert.equal(
      s.rt.gpu.allocatedSize[0],
      renderAllocation(DISPLAY[0], 0.5),
      `asked and drawn at once, not after the ${wait} ms the refused size waits`,
    )
    assert.deepEqual(held, [false, false, false], 'asked beside those in place, none held')
  } finally {
    await s.dispose()
  }
})

type Session = Awaited<ReturnType<typeof session>>

/** The view drawn at half the display, then asked three quarters: the half width, the bytes the step asks (`frameTargetAllocation`),
 *  what the targets in place hold but the temporal history (`released`), and the bytes of the view's Hi-Z pyramid among them. */
async function stepAsked(s: Session) {
  s.rt.views.main.scale.set({ min: 0.5, max: 0.5 })
  await s.frames(3)
  const half = renderAllocation(DISPLAY[0], 0.5),
    { gpu, vis } = s.rt,
    hiz = vis.gpuHiz!
  assert.equal(gpu.allocatedSize[0], half)
  assert.equal(hiz.width, half, 'the pyramid in place at the render size')
  s.rt.views.main.scale.set({ min: 0.75, max: 0.75 })
  const size = frameSizeOf(s.rt, {} as FrameSize)
  return {
    half,
    asked: frameTargetAllocation(s.rt, size, frameExtraBytes(s.rt, size)),
    released: gpu.targetBytes - (gpu.temporal?.historyBytes ?? 0),
    pyramid: pyramidHeldBytes(hiz.width, hiz.height) + level0LayerBytes(hiz.width, hiz.height),
  }
}

/** Four frames after a step the budget cannot hold, refused before anything is released: drawn in those in place, none held, never
 *  over the budget, the refusal of the `asked` bytes said once. */
async function keptInPlace(s: Session, half: number, asked: number) {
  const held: boolean[] = [],
    drawnIn: number[] = []
  await s.frames(4, (waits) => {
    held.push(waits || s.rt.run.heldEmpty)
    drawnIn.push(s.rt.gpu.allocatedSize[0])
    assert.ok(s.ledger.bytes <= s.box.limit, 'never over the budget')
  })
  assert.deepEqual(held, [false, false, false, false], 'no frame held')
  assert.deepEqual(drawnIn, Array(4).fill(half), 'drawn in those in place')
  const refused = s.said('frame-targets-refused')
  assert.equal(refused.length, 1, 'the refusal said, once')
  assert.equal(refused[0]?.context.requestedBytes, asked, 'the step asked')
}

// The budget knows ahead what a set made in place of those in place leaves: one it cannot hold even then is refused before any is released.
test('a step up the budget cannot hold once those in place are released keeps them: said, drawn in, none held (#1576)', async () => {
  const s = await session()
  try {
    const { half, asked } = await stepAsked(s)
    // No room beside them, and too little in place of them for the targets of three quarters.
    s.box.limit = s.ledger.bytes + 2 ** 20
    await keptInPlace(s, half, asked)
  } finally {
    await s.dispose()
  }
})

// A read under way keeps the display holding the image shown till it is done (`dropShownDisplay`): those in place give back all but it,
// which the budget knows ahead — a step it holds only once the display goes keeps them, never released for a set the budget refuses.
test('a step the budget holds only once the display goes, while a read keeps it, keeps those in place: drawn in, none held, never over the budget (#1576)', async () => {
  const s = await session()
  let land = () => {}
  try {
    const { half, asked, released, pyramid } = await stepAsked(s),
      { gpu, capture } = s.rt
    assert.equal(gpu.composedDisplay, gpu.displayTexture, 'the display holds the image shown')
    const display = madeTextureBytes(gpu.displayTexture!)
    // Room for the step in place of those in place — the pyramid in place held beside it till its frames are done —, with half the
    // display's bytes to spare: it fits only where the display goes too.
    s.box.limit = s.ledger.bytes + asked - (released - pyramid) + Math.floor(display / 2)
    capture.capturePending = new Promise<Uint8Array>(
      (done) => (land = () => done(new Uint8Array())),
    )
    await keptInPlace(s, half, asked)
  } finally {
    land()
    await s.dispose()
  }
})

// A new render size retires the Hi-Z pyramid in place, freed once the frames that name it are done, the one of that size made beside it
// (`hizResize`): those in place give back all but it, which the budget knows ahead — a step it holds only once the pyramid goes keeps them.
test('a step the budget holds only once the Hi-Z pyramid in place goes keeps those in place: drawn in, none held, never over the budget (#1576)', async () => {
  const s = await session()
  try {
    const { half, asked, released, pyramid } = await stepAsked(s)
    // Room for the step in place of those in place, the pyramid among them, with half its bytes to spare: it fits only where it goes too.
    s.box.limit = s.ledger.bytes + asked - released + Math.floor(pyramid / 2)
    await keptInPlace(s, half, asked)
  } finally {
    await s.dispose()
  }
})

// The pools' funding in flight when the scale steps (`poolFundingPending`): the grant comes late.
// The frames go on at the old scale in the targets in place, then the new size is drawn from one
// frame on, never a frame held for it.
test('a scale step whose grant comes late draws every frame at the old scale, then swaps once (#1576)', async () => {
  const s = await session()
  try {
    // No room for a second set (`asksAside`): the targets are funded beside the frames, then made.
    s.box.limit = s.ledger.bytes + Math.floor(s.ledger.bytes / 8)
    let fund = () => {}
    s.rt.run.funding.refreshing = startGrant(new Promise<void>((settle) => (fund = settle)))
    s.rt.views.main.scale.set({ min: 0.5, max: 0.75 })
    const held: boolean[] = [],
      drawnIn: number[] = []
    const seen = (asked: boolean) => {
      held.push(asked || s.rt.run.heldEmpty)
      drawnIn.push(s.rt.gpu.allocatedSize[0])
    }
    await s.frames(4, seen)
    assert.deepEqual(drawnIn, [DISPLAY[0], DISPLAY[0], DISPLAY[0], DISPLAY[0]], 'the old scale')
    fund()
    await s.frames(3, seen)
    assert.deepEqual(held, Array(7).fill(false), 'no frame held')
    assert.equal(drawnIn.at(-1), ASKED, 'then the new scale')
    const swaps = drawnIn.filter((width, k) => k > 0 && width !== drawnIn[k - 1]).length
    assert.equal(swaps, 1, `swapped once: ${drawnIn}`)
  } finally {
    await s.dispose()
  }
})

// A view at rest holds its frames still and the loop idles (`frameHeld`, `isStillFrame`): the funding in flight is the view's grant made
// aside (`asidePending`), so a held frame is never the still one and the loop asks on till the targets made after it are drawn. The final
// image does not depend on when the funding lands.
test('a still view whose funding lands late draws on the targets made after it, then rests, whenever it lands (#1576)', async () => {
  // No temporal pass: the quad rests within a few frames.
  const s = await session(0, { temporalAntialiasing: false })
  try {
    assert.equal((await s.loop(16)).at(-1)?.still, true, 'the view rests first')
    // No room for a second set (`asksAside`): the targets are funded beside the frames, then made.
    s.box.limit = s.ledger.bytes + Math.floor(s.ledger.bytes / 8)
    let fund = () => {}
    s.rt.run.funding.refreshing = startGrant(new Promise<void>((settle) => (fund = settle)))
    s.rt.views.main.scale.set({ min: 0.75, max: 0.75 })
    const meanwhile = await s.loop(6)
    assert.deepEqual(
      meanwhile.map(({ verdict, width, still }) => [verdict, width, still]),
      Array(6).fill(['still', DISPLAY[0], false]),
      'the image in place shown again, never said still: the loop asks on',
    )
    assert.equal(asidePending(s.rt), true, "the funding is the view's grant")
    fund()
    await new Promise((settle) => setTimeout(settle))
    const after = await s.loop(16)
    assert.equal(after.at(-1)?.still, true, `then it rests: ${JSON.stringify(after)}`)
    const drawn = after.filter(({ verdict }) => verdict !== 'still')
    assert.ok(drawn.length > 0, 'drawn on the targets made once it landed')
    assert.ok(
      after.every(({ width }) => width === ASKED),
      'every frame after it on the new targets',
    )
    assert.equal(s.rt.gpu.targetGrant, undefined, 'nothing more owed')
  } finally {
    await s.dispose()
  }
})
