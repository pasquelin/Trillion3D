import test from 'node:test'
import assert from 'node:assert/strict'
import { sphere } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { standing } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** Where each part of `ragdoll` stands now: its place, then its turn. */
const poses = (ragdoll: Ragdoll) =>
  ragdoll.parts.map(({ position, quaternion }) => [...position.elements, ...quaternion.elements])

/** The three parts that moved most between two `poses`, largest first, with their role and side:
 *  what goes non-finite first leaps first. */
function leaps(ragdoll: Ragdoll, was: number[][], now: number[][]) {
  return ragdoll.parts
    .map(({ role, side }, k) => ({
      part: `${role}${side ? (side < 0 ? ' left' : ' right') : ''}`,
      by: Math.hypot(...[0, 1, 2].map((i) => now[k][i] - was[k][i])),
    }))
    .sort((a, b) => b.by - a.by)
    .slice(0, 3)
}

/** A standing active ragdoll — guarding toward the ball (`act('guard')`) or not — that a 4 kg
 *  ball, continuous collision on, strikes at the head at 9 m/s 0.7 s after: the first frame
 *  anything of it went non-finite and left the simulation (`jolt.diverged()`, a part's pose on
 *  the page), and what of it — none, `null`. */
async function strike(guards: boolean, from: 1 | -1) {
  const { world, ragdoll } = await standing()
  if (guards) ragdoll.act('guard', { toward: { x: 0, y: 0, z: from } })
  world.run(frames(0.7))
  const at = ragdoll.part('head').position.clone()
  const ball = new Mesh(sphere(0.115), new Material('meshStandard'))
  ball.position.set(at.x, at.y, at.z + 4 * from)
  ball.physics = { type: 'dynamic', mass: 4, ccd: true, friction: 0.8, restitution: 0.15 }
  world.scene.add(ball)
  world.touch()
  world.run(1)
  const way = new Vector3().subVectors(at, ball.position).normalize().multiplyScalar(9)
  ball.physics!.velocity.set(way.x, way.y, way.z)
  let was = poses(ragdoll)
  for (let f = 0; f < frames(3); f++) {
    world.frame()
    world.step()
    const gone = world.jolt.diverged()
    world.receive()
    const now = poses(ragdoll)
    const broken = now.findIndex((pose) => !pose.every(Number.isFinite))
    if (gone.length || broken >= 0) {
      const part = broken >= 0 ? ragdoll.parts[broken] : null
      const numbers = broken >= 0 ? now[broken].map((v) => v.toFixed(3)).join(', ') : ''
      return {
        frame: f,
        gone: [...gone],
        part: part ? `${part.role} ${part.side}: ${numbers}` : 'none on the page',
        leapt: leaps(ragdoll, was, now),
      }
    }
    was = now
  }
  world.frame(0)
  return null
}

/** What `strike` found, told: the frame, the ids gone, the part and the leaps before. */
const toldOf = (failed: NonNullable<Awaited<ReturnType<typeof strike>>>) => {
  const leapt = failed.leapt.map(({ part, by }) => `${part} ${by.toFixed(3)} m`).join('; ')
  return `frame ${failed.frame} after the throw: went non-finite (ids ${failed.gone.join(', ')}); first part non-finite on the page: ${failed.part}; leapt most the frame before: ${leapt}`
}

for (const guards of [true, false])
  for (const from of [1, -1] as const)
    test(`struck on the head by a 4 kg ball at 9 m/s ${guards ? 'while it guards toward it' : 'unguarded'} (from ${from > 0 ? 'behind' : 'its front'}), every part stays finite and none leaves the simulation`, async () => {
      const failed = await strike(guards, from)
      assert.ok(failed === null, failed ? toldOf(failed) : '')
    })
