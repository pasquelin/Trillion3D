import test from 'node:test'
import assert from 'node:assert/strict'
import v8 from 'node:v8'
import { boundedShot } from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { gcOf } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Group, Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { humanoid, ragdollPage } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { fillRagdollHelper } from './ragdollHelper.ts'
import type { PartControl } from './ragdollParts.ts'
import { ReachControl } from './ragdollReach.ts'
import { nearestPart, STRIKES_UNMADE } from './ragdollStrikes.ts'
import type { Ragdoll, RagdollGuides } from './ragdollTypes.ts'

const gc = gcOf()

/** The bytes `run` makes a call, warmed as a page that ran a while has it, read over windows short
 *  enough that no collection falls in one — a run of kilobytes fills the young space within a
 *  few thousand calls, and a window a collection cuts reads what was left, not what was made —:
 *  the middle of five. */
function bytesPerCall(run: () => void) {
  for (let i = 0; i < 20_000; i++) run()
  const read: number[] = []
  for (let w = 0; w < 5; w++) {
    gc()
    const before = v8.getHeapStatistics().used_heap_size
    for (let i = 0; i < 200; i++) run()
    read.push((v8.getHeapStatistics().used_heap_size - before) / 200)
  }
  return read.sort((a, b) => a - b)[2]
}

/** The bytes a call that should make nothing makes, warmed ten times longer: the least of twenty
 *  such windows. What the VM compiles in a window only adds to it, and a call that makes nothing
 *  fills no young space: no collection cuts one. */
function leastBytesPerCall(run: () => void) {
  for (let i = 0; i < 200_000; i++) run()
  let least = Infinity
  for (let w = 0; w < 20; w++) {
    gc()
    const before = v8.getHeapStatistics().used_heap_size
    for (let i = 0; i < 200; i++) run()
    least = Math.min(least, (v8.getHeapStatistics().used_heap_size - before) / 200)
  }
  return least
}

/** A humanoid's ragdoll on the page, made: its parts framed where they stand. */
function made(): Ragdoll {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  page.frame()
  return ragdoll
}

test('a hit finds the part it strikes making no vector (no module)', () => {
  const ragdoll = made()
  const parts = ragdoll.parts as readonly PartControl[],
    point = [0.3, 1.4, 0.1]
  // Each part's capsule measured on scratch: what is left is the numbers the VM boxes. Five
  // vectors a part, as it was, make some 19 kB a hit for this humanoid's 12 parts.
  const bytes = bytesPerCall(() => nearestPart(ragdoll.asset, parts, 1, point))
  assert.ok(bytes < 2048, `${bytes} bytes a hit`)
})

test('lookAt, aim and grab called each frame on a still or a moving point make nothing (no module)', () => {
  const ragdoll = made()
  const crate = new Object3D()
  crate.position.set(0.5, 1, 0)
  const still = new Vector3(0.3, 1.5, 2),
    moving = new Vector3(0.3, 1.5, 2),
    onWorld = { hands: -1 } as const,
    onCrate = { hands: -1, object: crate } as const
  const reach = new ReachControl(() => {})
  // A point's three numbers in a list, as a call could make them, are 72 bytes; the VM, as it
  // compiled the call, boxes none of the point's numbers or two (32 bytes). A grip on an object
  // is worked out in scratch, no number handed to a call: the reach called alone, as it was, made
  // some 270 bytes a call there.
  const calls = {
    lookAt: (at: Vector3) => ragdoll.lookAt(at),
    aim: (at: Vector3) => ragdoll.aim(at, 1),
    grab: (at: Vector3) => ragdoll.grab(at, onWorld),
    'grab on an object': (at: Vector3) => ragdoll.grab(at, onCrate),
    'grab on an object, the reach alone': (at: Vector3) => reach.grab(at, onCrate),
  }
  for (const [name, call] of Object.entries(calls)) {
    const kept = leastBytesPerCall(() => call(still))
    const moved = leastBytesPerCall(() => call(moving.set(moving.x + 1e-6, 1.5, 2)))
    assert.ok(kept < 48 && moved < 48, `${name}: ${kept} bytes still, ${moved} moving (48 at most)`)
  }
})

test('a reflex, a damping and a shot reaction checked each frame make no string (no module)', () => {
  const ragdoll = made()
  // The name a refusal tells, joined each call as it was, is some 24 to 40 bytes.
  const checks = {
    reflex: () => void (ragdoll.reflexes.balance = 0.5),
    damping: () => void (ragdoll.damping.tumble = 0.5),
    'shot reaction': () => void boundedShot('snap', 0.5),
  }
  for (const [name, check] of Object.entries(checks)) {
    const bytes = leastBytesPerCall(check)
    assert.ok(bytes < 16, `${name}: ${bytes} bytes a check`)
  }
})

test('a hit on a ragdoll not made yet frames it on its animation making no rig, its last hits kept (no module)', () => {
  const page = ragdollPage()
  const { ragdoll } = page.place()
  const point = { x: 0, y: 1.5, z: 0 },
    push = { x: 0, y: 0, z: -1 }
  // A rig and a pose made for each hit make some 17 kB; its framing, the part found and the
  // strike kept, some 2.3 kB.
  const bytes = bytesPerCall(() => ragdoll.hit(point, push))
  assert.ok(bytes < 4096, `${bytes} bytes a hit`)
  assert.equal((ragdoll as RagdollHandle)._strikes.length, STRIKES_UNMADE)
})

test('the guides lit part to part make the pick they keep and the colours they change alone (no module)', () => {
  const { model } = humanoid()
  const guides = new Group() as RagdollGuides
  fillRagdollHelper(guides, model)
  const picks = [
    { part: 1, kind: 'capsule' },
    { part: 2, kind: 'cone' },
  ] as const
  let i = 0
  // Three lists a guide and a colour parsed a guide, as it was, made some 13 kB a call.
  const bytes = bytesPerCall(() => guides.hover(picks[i++ & 1]))
  assert.ok(bytes < 512, `${bytes} bytes a call`)
})
