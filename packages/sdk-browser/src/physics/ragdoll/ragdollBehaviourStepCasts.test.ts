// A step's casts over plain ground (`ragdollStep.cpp` landing and onGround, `ragdollEdge.cpp`
// pastEdge, `jolt_scene_cast_visits`): a step's landing is set on the ground by one cast as it
// begins and one at each frame its target follows the capture point; a landing found on ground is
// no edge, and the teeter asks no cast more. The reflexes' cost: a teeter, a way over a wall and a
// windmill with nothing to answer cost nothing and move nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { at, stepCasts } from './ragdollBehaviourBody.fixture.ts'

/** The humanoid's step (`stepCasts`), its teeter, way over a wall and windmill at `strength`. */
const teetering = (strength: number) =>
  stepCasts(
    (ragdoll) =>
      (ragdoll.reflexes = {
        teeter: strength,
        overWall: strength,
        windmill: strength,
        getUp: 0,
      }),
  )

test('a step over plain ground casts as many times with its teeter, way over a wall and windmill on as off, and moves bit for bit the same', async () => {
  const [on, off] = [await teetering(1), await teetering(0)]
  const told = `on: ${on.casts} casts, stepped ${at(on.stepped)}; off: ${off.casts} casts, stepped ${at(off.stepped)}`
  assert.ok(on.stepped !== undefined && on.lost === undefined, `it stepped and stood: ${told}`)
  assert.equal(on.digest, off.digest, `the same step: ${told}`)
  assert.equal(on.casts, off.casts, `no cast more for reflexes with nothing to answer: ${told}`)
})
