// What the thin water holds of the device and of the scene once its last surface left, or once its setting went off: every
// target, the caustics' map and the ripples given back after a second without water, whatever the image does meanwhile; nothing
// made again for a water that is back before; the bytes told those allocated; and no object of the scene held.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { drawnUntil, servedFamily, servedRun } from '../../frame/slots/passSlot.fixture.ts'
import { WATER_CAUSTICS_PASS, WATER_RIPPLES_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import { textureBytesOf } from '../../gpu/core/textureBytes.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { HOLD_IDLE_MS } from '../../frame/holdIdle.fixture.ts'
import { frameSizeOf, type FrameSize } from '../../frame/backend/state/renderScale.ts'
import { frameExtraBytes } from '../../frame/prepare/targetAllocation.ts'
import { blendNodeOf } from '../../placement/hidden.ts'
import { wavesAt } from './caustics/plan.fixture.ts'
import { loadWaterCode } from './kit.fixture.ts'
import { waterBytes } from './waterBytes.ts'
import { waterSession } from './waterSession.fixture.ts'

type Session = ReturnType<typeof waterSession>
const EVERY = { thinWaterRipples: true, thinWaterCaustics: true }

/** The bytes of what `session`'s device holds under a label `of` names. */
function bytesOf({ gpu, rt }: Session, of: (label: string) => boolean) {
  destroyRetired(rt.gpu.device!)
  const names = (label?: string) => of(label ?? '')
  const buffers = madeAlive(gpu, names, gpu.buffers),
    textures = madeAlive(gpu, names, gpu.textures)
  return (
    buffers.reduce((sum, { size }) => sum + size, 0) +
    textures.reduce((sum, texture) => sum + textureBytesOf(texture as never)!, 0)
  )
}
const everything = (session: Session) => bytesOf(session, () => true)
const causticsHeld = (session: Session) =>
  bytesOf(session, (label) => label.startsWith(WATER_CAUSTICS_PASS))
/** What the water's targets and ripples weigh: its caustics are counted with their view, its exclusion table with the session. */
const targetsHeld = (session: Session) =>
  bytesOf(
    session,
    (label) =>
      label.startsWith('Trillion3D water') &&
      !label.startsWith(WATER_CAUSTICS_PASS) &&
      !/exclusion|stand-in/.test(label),
  )

/** Runs `use` over the grid's water carried by waves, drawn until its targets, its caustics and its ripples are all held. */
async function overWater(
  use: (session: Session) => Promise<void>,
  context: Parameters<typeof waterSession>[3] = {},
) {
  const served = servedFamily('water', loadWaterCode)
  served.open()
  const session = waterSession(EVERY, true, undefined, context)
  await servedRun(served, session, async () => {
    await session.backend.prepare()
    await session.draw(1)
    ;(blendNodeOf(session.rt.blendState.waterItems[0]!) as { waves?: unknown }).waves = wavesAt(2)
    const whole = () =>
      session.gpu.commands.includes(`render ${WATER_CAUSTICS_PASS}`) &&
      session.gpu.commands.includes(`compute ${WATER_RIPPLES_PASS}`)
    await drawnUntil(session, whole, 60)
    assert.ok(whole(), 'the water drawn whole')
    await use(session)
  })
}

/** Draws the image the water leaves in by `leave`, then lets the idle time pass, no other image drawn. */
async function leaves(t: TestContext, session: Session, leave: () => void) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  leave()
  await session.draw(1)
  t.mock.timers.tick(HOLD_IDLE_MS)
  t.mock.timers.reset()
}

test('a hundred additions and removals bring the bytes back to where they started', async (t) => {
  await overWater(async (session) => {
    const { blendState } = session.rt,
      items = blendState.waterItems
    const leave = () => void (blendState.waterItems = [])
    // The rest of the scene settled: what moves from here is the water's.
    await session.draw(30)
    const drawn = targetsHeld(session) + causticsHeld(session)
    await leaves(t, session, leave)
    const start = everything(session)
    assert.equal(targetsHeld(session) + causticsHeld(session), 0, 'nothing of the water left')
    for (let turn = 0; turn < 100; turn++) {
      blendState.waterItems = items
      await session.draw(1)
      assert.equal(targetsHeld(session) + causticsHeld(session), drawn, 'whole at its first image')
      await leaves(t, session, leave)
      assert.equal(everything(session), start)
    }
  })
})

test('the setting turned off gives back the same bytes', async (t) => {
  await overWater(async (session) => {
    const { blendState } = session.rt,
      items = blendState.waterItems
    await leaves(t, session, () => void (blendState.waterItems = []))
    assert.equal(targetsHeld(session) + causticsHeld(session), 0)
    blendState.waterItems = items
    await session.draw(1)
    assert.ok(targetsHeld(session) > 0 && causticsHeld(session) > 0)
    await leaves(t, session, () => session.switchWater(false))
    assert.equal(targetsHeld(session) + causticsHeld(session), 0)
  })
})

test('a water that leaves and is back from one image to the next makes nothing again', async () => {
  await overWater(async (session) => {
    const { gpu, rt } = session,
      items = rt.blendState.waterItems,
      made = () => [
        ...[...gpu.textures, ...gpu.buffers].filter(({ label }) =>
          label?.startsWith('Trillion3D water'),
        ),
      ]
    const before = made().length
    for (let turn = 0; turn < 20; turn++) {
      rt.blendState.waterItems = turn % 2 ? items : []
      await session.draw(1)
    }
    assert.equal(made().length, before)
  })
})

for (const viewport of [
  [64, 40],
  [90, 74],
] as [number, number][])
  test(`the bytes told are those of the live textures and buffers: ${viewport.join(' × ')} at a half`, async (t) => {
    await overWater(
      async (session) => {
        const { rt } = session
        const told = () => waterBytes(rt, ...rt.gpu.allocatedSize)
        // This water covers little of the view, so no image copied the scene's depth: it is told all the same (`holdDepthCopy`), and nothing else is.
        assert.equal(rt.blendState.waterTargets!.sceneDepth, undefined)
        const [across, down] = rt.gpu.allocatedSize,
          depthCopy = across * down * 4
        assert.equal(told(), targetsHeld(session) + depthCopy)
        const asked = told(),
          extra = frameExtraBytes(rt, frameSizeOf(rt, {} as FrameSize))
        t.mock.timers.enable({ apis: ['setTimeout'] })
        rt.blendState.waterItems = []
        await session.draw(1)
        t.mock.timers.tick(HOLD_IDLE_MS - 1)
        assert.ok(targetsHeld(session) > 0, 'kept for a water that is back within the second')
        assert.equal(told(), 0, 'and asked of no budget twice: the ledger counts it live')
        assert.equal(frameExtraBytes(rt, frameSizeOf(rt, {} as FrameSize)), extra - asked)
        t.mock.timers.tick(1)
        assert.deepEqual([told(), targetsHeld(session)], [0, 0])
      },
      { viewport, renderScale: 0.5 },
    )
  })

test('the bytes told follow each setting that moves them, whatever it is turned to', async () => {
  await overWater(
    async (session) => {
      const { rt, rules } = session
      for (const [name, value] of [
        ['thinWaterRefractionDownsample', 2],
        ['thinWaterRefractionCulling', true],
        ['thinWaterRefractionDepthCulling', 3],
        ['thinWaterRefractionCulling', false],
        ['thinWaterCaustics', false],
        ['thinWaterRipples', false],
        ['thinWaterRipples', true],
      ] as const) {
        rules.setThinWater(name, value)
        const follows = () =>
          waterBytes(rt, ...rt.gpu.allocatedSize) === targetsHeld(session) &&
          causticsHeld(session) > 0 === name.startsWith('thinWaterRefraction')
        await drawnUntil(session, follows, 60)
        assert.ok(follows(), `${name} ${value}`)
      }
    },
    { viewport: [90, 74], renderScale: 0.5 },
  )
})

test('a session closed before the idle time ends leaves nothing to run after it', async (t) => {
  await overWater(async (session) => {
    const { gpu, blendState } = session.rt
    t.mock.timers.enable({ apis: ['setTimeout'] })
    blendState.waterItems = []
    await session.draw(1)
    await session.backend.dispose()
    assert.equal(targetsHeld(session) + causticsHeld(session), 0)
    const { device } = gpu
    let reads = 0
    Object.defineProperty(gpu, 'device', { get: () => (reads++, device) })
    t.mock.timers.tick(HOLD_IDLE_MS)
    assert.equal(reads, 0, 'the wait was stopped')
  })
})

test('a water back before the idle time ends, its image late, loses nothing; gone again, it is given back', async (t) => {
  await overWater(async (session) => {
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const held = targetsHeld(session) + causticsHeld(session)
    session.switchWater(false)
    await session.draw(1)
    t.mock.timers.tick(HOLD_IDLE_MS - 100)
    session.switchWater(true)
    t.mock.timers.tick(100)
    assert.equal(targetsHeld(session) + causticsHeld(session), held, 'kept, no image drawn yet')
    // Off again before any image showed it: the wait starts anew.
    session.switchWater(false)
    await session.draw(1)
    t.mock.timers.tick(HOLD_IDLE_MS)
    assert.equal(targetsHeld(session) + causticsHeld(session), 0)
  })
})
