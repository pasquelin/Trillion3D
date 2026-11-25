// A row staged by the engine (`ragdollStage.ts`) about the test humanoid: lying at rest after a fall
// of its own; hanging by both hands from its bar, what it stood on taken out of the world; a
// ladder's rungs and rails; let go over a drop moving at its run by pushes on its parts, where one
// let go still stays still; refused for a row it cannot stage — a staging value past its bounds, a
// model in no scene, other bodies with no maker, a creature's row on a person, a start not reached
// in its wait, its scene then taken away —; stopped by its signal; other bodies made on figures
// given late, facing as the body's model; and shown once staged when `show` is given a world.
// Lengths in metres, a frame one fixed step; its front -z.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { made, waitUntil, withPerson } from './ragdollBehaviour.fixture.ts'
import { n } from './ragdollBehaviourBody.fixture.ts'
import { motionOf, staged, stagingOf } from './ragdollBehaviourStand.fixture.ts'
import { stageBehaviour } from './ragdollStage.ts'
import { stageWorld } from './ragdollStageWorld.fixture.ts'
import type { RagdollStaged } from './ragdollTypes.ts'

test('a lying start: staged at rest after a fall of its own, with no get-up', async () => {
  const { ragdoll } = await staged({ ...ragdollBehaviour('balance'), from: 'lying' })
  assert.ok(ragdoll.is('settled') && ragdoll.is('fallen'), 'it lies at rest')
  assert.equal(ragdoll.reflexes.getUp, 0, 'it stays down')
})

test('a hanging start: it hangs by both hands from its bar, the stand it stood on taken away', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('dangle'))
  assert.ok(ragdoll.is('gripLeft') && ragdoll.is('gripRight'), 'both hands grip')
  assert.ok(ragdoll.is('hanging') && !ragdoll.is('standing'), 'it hangs')
  const [stand] = stagingOf(world)!.nodes.get('floor')!
  assert.ok(stand.parent === null, 'its stand taken out of the world, still named among the nodes')
  assert.equal(stagingOf(world)!.nodes.get('bar')!.length, 1, 'its bar stands')
})

test("a ladder's rungs are its nodes, lowest first, its two rails drawn on the lowest", async () => {
  const { world } = await staged(ragdollBehaviour('ladder'))
  const rungs = stagingOf(world)!.nodes.get('ladder')!
  assert.equal(rungs.length, 9, 'its rungs')
  assert.ok(
    rungs.every((rung, k) => !k || rung.position.y > rungs[k - 1].position.y),
    'lowest first',
  )
  assert.equal(rungs[0].children.length, 2, 'two rails')
})

test("a drop's run sets the body going along its front at its legs a second, by pushes on its parts; let go still, it goes nowhere", async () => {
  const across = async (run: number) => {
    const row = ragdollBehaviour('landRoll')
    const { world, ragdoll } = await staged({ ...row, needs: [{ kind: 'drop', height: 1, run }] })
    const motion = motionOf(ragdoll)
    world.run(1)
    motion.read()
    return { speed: -motion.velocity.z, leg: ragdoll.measures.leg }
  }
  const [going, still] = [await across(1), await across(0)]
  const said = `${n(going.speed)} m/s going, ${n(still.speed)} m/s still`
  assert.ok(Math.abs(going.speed - going.leg) < 0.3 * going.leg, `a leg a second ahead: ${said}`)
  assert.ok(Math.abs(still.speed) < 0.05, `still: ${said}`)
})

test('a staging it cannot do is refused: a value past its bounds, a model in no scene, other bodies with no maker', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: withPerson })
  const body = ragdoll as RagdollHandle,
    stage = stageWorld(world)
  const plain = ragdollBehaviour('balance')
  assert.throws(
    () => stageBehaviour(body, plain, stage, { staging: { wait: { settle: -1 } } }),
    RangeError,
  )
  assert.throws(() => stageBehaviour(body, ragdollBehaviour('holdHands'), stage), /another/)
  // A creature's row on a person: refused, naming the creature's legs it lacks.
  assert.throws(() => stageBehaviour(body, ragdollBehaviour('otherSkeletons'), stage), /foreLeg/)
  model.removeFromParent()
  assert.throws(() => stageBehaviour(body, plain, stage), /scene/)
})

test("aborted, a staging stops at once: its scene taken away, refused with the signal's reason; aborted before, it starts none", async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const abort = new AbortController(),
    options = { signal: abort.signal }
  const row = ragdollBehaviour('leanToObject')
  const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world), options)
  world.run(2)
  assert.ok(!staging.over, 'under way')
  abort.abort()
  assert.ok(staging.over, 'stopped')
  assert.equal((staging.error as DOMException).name, 'AbortError')
  assert.ok((staging.object?.parent ?? null) === null, 'its thing taken away')
  await assert.rejects(staging.done, { name: 'AbortError' })
  assert.throws(() => stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world), options), {
    name: 'AbortError',
  })
})

test("other bodies are made on the figures the page gives once they come, turned as the body's model stands — whatever way its figure faces at rest", async () => {
  const world = await ragdollWorld()
  // A figure that faces +z at rest, as a glTF one does: its left and right legs named the other
  // way round, its front — up across its hips' line from left to right — the other way.
  const mirrored = (asset: Parameters<typeof withPerson>[0]) => {
    const person = withPerson(asset)
    return {
      parts: person.parts.map((p) => (p.role === 'thigh' ? { ...p, side: -p.side as -1 | 1 } : p)),
    }
  }
  const { ragdoll, model } = made(world, [0, 0, 0], { asset: mirrored })
  const row = {
    ...ragdollBehaviour('balance'),
    needs: [
      {
        kind: 'character',
        count: 1,
        ahead: 1,
        aside: 0,
        around: 0,
        faces: 'ahead',
        from: 'standing',
      },
    ],
  } as const
  const another = async () => humanoid().model
  const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world), { another })
  await waitUntil(world, () => staging.over, 5)
  assert.ok(staging.over && !staging.error, `staged (${String(staging.error)})`)
  const [other] = staging.others
  // Facing as the body does: its model turned as the body's, not by the way its hips face.
  assert.ok(Math.abs(other.model.quaternion.dot(model.quaternion)) > 1 - 1e-9, 'turned as the body')
})

test('a start not reached within its wait refuses the staging and takes its scene away', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const row = ragdollBehaviour('throwObject')
  const options = { staging: { wait: { carry: 0.1 } } }
  const staging = stageBehaviour(ragdoll as RagdollHandle, row, stageWorld(world), options)
  while (!staging.over) world.run(1)
  assert.match(staging.error?.message ?? '', /hold its object up within 0.1 s/)
  assert.ok((staging.object?.parent ?? null) === null, 'its crate taken away')
})

test('show given a world stages its row first, then shows it about the object its scene holds', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = made(world, [0, 0, 0], { asset: withPerson })
  const got: { staged?: RagdollStaged } = {}
  void ragdoll.show('leanToObject', {}, undefined, stageWorld(world)).then((s) => (got.staged = s))
  await waitUntil(world, () => got.staged !== undefined, 5)
  const { staged: shown } = got
  assert.ok(shown, 'staged and shown')
  assert.ok(shown.object?.parent, 'its object in the scene')
  assert.ok(ragdoll.acting('lean'), 'it leans toward it')
  shown.dispose()
  assert.ok((shown.object?.parent ?? null) === null, 'its scene taken away')
})
