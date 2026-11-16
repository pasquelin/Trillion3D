// The spring arm's rotation and reach, as `USpringArmComponent::GetTargetRotation` and
// `UpdateDesiredArmLocation` place it: what it follows, axis by axis; its offsets; its probe; its
// lag markers drawn through the world's guides.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CHARACTER_ARM_DEFAULTS as ARM_DEFAULTS,
  type SpringArmSettings,
} from '../../../../sdk-core/src/collision/springArmSettings.ts'
import { SPRING_ARM_DEFAULTS } from '../../../../sdk-core/src/collision/springArmDefaults.ts'
import type { ArmProbe } from '../../../../sdk-core/src/collision/characterSettings.ts'
import { createGuideSet, type Guides } from '../../modules/guides/engine.ts'
import { guidesHeld } from '../../modules/guides/kit.fixture.ts'
import { armUnder, mountAt } from './springArm.fixture.ts'

/** Numbers rounded to the micrometre. */
const round = (values: ArrayLike<number>) =>
  Array.from(values, (v) => Math.round(v * 1e6) / 1e6 + 0)

/** Where an arm of 4 m under `settings` puts the camera, the look turned 90° left and pitched 30°
 *  down, the parent turned `parent` (`[pitch, yaw, roll]` degrees), from a pivot at the origin. */
function cameraAt(
  settings: Partial<SpringArmSettings>,
  parent: [number, number, number] = [0, 0, 0],
) {
  const s = { ...SPRING_ARM_DEFAULTS, armLength: 4, armCollision: false, ...settings }
  const arm = armUnder(s)
  arm.place(mountAt([0, 0, 0], 90, -30, parent), 0)
  return round(arm.out.position)
}

const S30 = 4 * Math.sin(Math.PI / 6),
  C30 = 4 * Math.cos(Math.PI / 6)

test('the arm turns as its parent by default, as the look with `armFollowsLook`', () => {
  // Unreal's arm: no control rotation; the parent turned 90° left puts the camera on +x.
  assert.deepEqual(cameraAt({}, [0, 90, 0]), [4, 0, 0])
  // `bUsePawnControlRotation`: the look's yaw and pitch, behind and above.
  assert.deepEqual(cameraAt({ armFollowsLook: true }), round([C30, S30, 0]))
})

test('an axis not inherited is held: the pitch level or at `armPitch`, the yaw facing −z, the roll upright', () => {
  const look = { armFollowsLook: true }
  assert.deepEqual(cameraAt({ ...look, armInheritPitch: false }), [4, 0, 0])
  assert.deepEqual(cameraAt({ ...look, armPitch: -Math.PI / 2 }), [0, 4, 0], 'held straight down')
  assert.deepEqual(cameraAt({ ...look, armInheritYaw: false }), round([0, S30, C30]))
  // A parent rolled 90° about the view axis: inherited, the camera's up is the world's −x.
  const rolled = { armOffset: [0, 1, 0] as const, armLength: 0 }
  assert.deepEqual(cameraAt(rolled, [0, 0, 90]), [-1, 0, 0])
  assert.deepEqual(cameraAt({ ...rolled, armInheritRoll: false }, [0, 0, 90]), [0, 1, 0])
})

test('`armTargetOffset` moves the origin in the world; `armOffset` moves the camera in the arm’s frame', () => {
  // The look turned 90° left and 30° down: the arm's right is −z.
  const look = { armFollowsLook: true }
  assert.deepEqual(cameraAt({ ...look, armTargetOffset: [0, 1, 0] }), round([C30, S30 + 1, 0]))
  assert.deepEqual(cameraAt({ ...look, armOffset: [1, 0, 0] }), round([C30, S30, -1]))
})

test('the probe sweeps from the origin to the camera in `armProbeChannel`, and the camera stops at the clear share', () => {
  const asked: {
    from: number[]
    to: number[]
    radius: number
    channel: string
    answer(share: number): void
  }[] = []
  const probe: ArmProbe = (from, to, radius, channel, answer) =>
    void asked.push({ from: Array.from(from), to: Array.from(to), radius, channel, answer })
  const s = {
    ...SPRING_ARM_DEFAULTS,
    armProbeChannel: 'visibility' as const,
    armTargetOffset: [0, 2, 0] as const,
  }
  let moved = 0
  const arm = armUnder(s, () => moved++),
    { out } = arm
  arm.place(mountAt([0, 0, 0]), 0, probe)
  assert.deepEqual(
    asked.map(({ from, to, radius, channel }) => [from, to, radius, channel]),
    [[[0, 2, 0], [0, 2, 3], 0.12, 'visibility']],
  )
  arm.place(mountAt([0, 0, 0]), 1 / 60, probe)
  assert.equal(asked.length, 1, 'one sweep at a time')
  asked[0].answer(0.5)
  assert.equal(moved, 1, 'an answer that moves the camera asks for a frame')
  arm.place(mountAt([0, 0, 0]), 1 / 60, probe)
  assert.deepEqual(round(out.position), [0, 2, 1.5], 'pulled in to the clear half')
  assert.equal(asked.length, 2, 'answered, the next is asked')
  s.armLength = 0
  arm.arm.heard()
  asked[1].answer(1)
  arm.place(mountAt([0, 0, 0]), 1 / 60, probe)
  assert.equal(asked.length, 2, 'an arm of no length sweeps nothing, as Unreal’s')
  assert.deepEqual(round(out.position), [0, 2, 0])
})

test('a lagging arm sweeps from its origin, not from where the lag holds it, as Unreal’s', () => {
  const asked: { from: number[]; to: number[]; answer(share: number): void }[] = []
  const probe: ArmProbe = (from, to, _radius, _channel, answer) =>
    void asked.push({ from: Array.from(from), to: Array.from(to), answer })
  const s = { ...SPRING_ARM_DEFAULTS, armLength: 2, armLag: true, armLagSpeed: 1 }
  const arm = armUnder(s),
    { out } = arm
  arm.place(mountAt([0, 0, 0]), 0, probe)
  asked[0].answer(1)
  arm.place(mountAt([4, 0, 0]), 0.25, probe)
  // The origin ran to x = 4; the lag holds it back; the sweep goes from the origin to the camera.
  const lagged = out.position[0]
  assert.ok(lagged < 4, `held back at ${lagged}`)
  assert.deepEqual(round(asked[1].from), [4, 0, 0])
  assert.deepEqual(round(asked[1].to), round([lagged, 0, 2]))
  asked[1].answer(0.5)
  arm.place(mountAt([4, 0, 0]), 0, probe)
  // Half the way from the origin to where the lagged arm's end stands (the lag no further on).
  assert.deepEqual(round(out.position), round([4 + (lagged - 4) / 2, 0, 1]))
})

/** An arm of 1 m that lags, without substeps, and draws its lag markers through `guides`: placed at
 *  the origin, then half a second on with the origin moved 1 m along x, so that it lags and draws
 *  them. Its settings are `s`, for a test to write. */
function laggingWithMarkers(guides: Guides) {
  const s: SpringArmSettings = {
    ...ARM_DEFAULTS,
    ...{ armLength: 1, armLag: true, armLagSpeed: 1, armLagSubstepping: false },
    armDrawLagMarkers: true,
  }
  const arm = armUnder(
    s,
    () => {},
    () => guides,
  )
  arm.place(mountAt([0, 0, 0]), 0)
  arm.place(mountAt([1, 0, 0]), 0.5)
  return { s, arm }
}

test('the lag markers are drawn through the world’s guides while the arm lags, red once held', () => {
  const drawn: { kind: string; positions: number[]; color?: unknown }[] = []
  const shape = (kind: string, positions: ArrayLike<number>, color?: unknown) => {
    const entry = { kind, positions: Array.from(positions), color }
    drawn.push(entry)
    const handle = {
      setPositions: (next: ArrayLike<number>) => ((entry.positions = Array.from(next)), handle),
      setColor: (next: unknown) => ((entry.color = next), handle),
      remove: () => void drawn.splice(drawn.indexOf(entry), 1),
    }
    return handle
  }
  const guides = {
    points: ({ positions }: { positions: ArrayLike<number> }) => shape('points', positions),
    lines: ({ positions, color }: { positions: ArrayLike<number>; color: unknown }) =>
      shape('lines', positions, color),
  } as unknown as Guides
  const { s, arm } = laggingWithMarkers(guides)
  const line = () => drawn.find(({ kind }) => kind === 'lines')
  assert.deepEqual(
    drawn.map(({ kind }) => kind),
    ['points', 'lines'],
  )
  assert.deepEqual(
    round(line()!.positions),
    [1, 0, 0, 0.5, 0, 0],
    'origin, then where the lag holds it',
  )
  assert.deepEqual(line()!.color, [0, 1, 0])
  s.armLagMaxDistance = 0.1
  arm.place(mountAt([2, 0, 0]), 0.5)
  assert.deepEqual(line()!.color, [1, 0, 0], 'held by the max distance: red')
  s.armDrawLagMarkers = false
  arm.arm.heard()
  assert.equal(drawn.length, 0, 'off, they leave the guides at the write')
  arm.place(mountAt([2, 0, 0]), 0.5)
  assert.equal(drawn.length, 0, 'and are not drawn again')
})

test('a page clearing its guides leaves the lag markers, the arm’s own to take away', () => {
  const guides = createGuideSet()
  const { s, arm } = laggingWithMarkers(guides)
  assert.equal(guidesHeld(guides)?.size, 2, 'the dots and the line')
  guides.clear()
  assert.equal(guidesHeld(guides)?.size, 2, 'the page’s clear leaves the engine’s own')
  arm.place(mountAt([2, 0, 0]), 0.5)
  assert.equal(guidesHeld(guides)?.size, 2, 'drawn on at the next frame')
  s.armDrawLagMarkers = false
  arm.arm.heard()
  assert.equal(guidesHeld(guides)?.size, 0, 'the arm takes them away')
})
