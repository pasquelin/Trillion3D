import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import type {
  RagdollAsset,
  RagdollJoint,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  PART_POSE_WORDS,
  RAGDOLL_PART_AT as AT,
  RAGDOLL_PART_WORDS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { createRagdollRig } from './ragdollRig.ts'
import { skeletonOf } from './ragdollSkeleton.ts'

/** The fixture's spine: twisting about y, its plane axis x, every bone unturned at rest. */
const SPINE = 1

/** The RAGDOLL words of the humanoid's ragdoll with its spine's joint changed by `change`. */
function words(change: Partial<RagdollJoint> = {}) {
  const { model, asset } = humanoid()
  const parts = asset.parts.map((part, k) =>
    k === SPINE ? { ...part, joint: { ...part.joint, ...change } } : part,
  )
  const rig = createRagdollRig(skeletonOf(model), { parts } as RagdollAsset, 1, model)
  const now = new Float32Array(parts.length * PART_POSE_WORDS)
  for (let k = 0; k < parts.length; k++) now[k * PART_POSE_WORDS + 6] = 1
  const out = rig.words(
    parts.map((_, k) => k),
    now,
  )
  return { words: out, floats: new Float32Array(out.buffer) }
}

/** The spine's floats from its word `at`, `count` of them. */
const spine = (floats: Float32Array, at: number, count: number) => {
  const o = SPINE * RAGDOLL_PART_WORDS + at
  return [...floats.subarray(o, o + count)]
}

test("a cone's middle left out or at 0 writes the joint's words bit for bit as before them", () => {
  const plain = words({ planeCentre: undefined, normalCentre: undefined }).words
  assert.deepEqual(words({ planeCentre: 0, normalCentre: 0 }).words, plain)
  assert.deepEqual(words({ planeCentre: 0 }).words, plain)
  // Unturned bones: the parent's frame holds the spine's axes as the asset gives them.
  assert.deepEqual(
    spine(new Float32Array(plain.buffer), AT.jointOnParent + 3, 6),
    [0, 1, 0, 1, 0, 0],
  )
})

test("the parent's frame is turned to the cone's middle, R(plane, pc) · R(twist × plane, nc)", () => {
  const [pc, nc] = [0.5, 0.3]
  const { floats } = words({ planeCentre: pc, normalCentre: nc })
  const t = [0, 1, 0],
    p = [1, 0, 0],
    n = [0, 0, -1] // twist × plane
  // R(plane, pc) turns twist to twist·cos(pc) − n·sin(pc) and leaves plane; R(n, nc) turns twist
  // toward plane and plane toward −twist. So Q·twist = cos(nc)·(twist·cos(pc) − n·sin(pc)) +
  // plane·sin(nc), and Q·plane = plane·cos(nc) − sin(nc)·(twist·cos(pc) − n·sin(pc)).
  const swung = t.map((v, i) => v * Math.cos(pc) - n[i] * Math.sin(pc))
  const twist = swung.map((v, i) => Math.cos(nc) * v + p[i] * Math.sin(nc))
  const plane = swung.map((v, i) => p[i] * Math.cos(nc) - Math.sin(nc) * v)
  const turned = spine(floats, AT.jointOnParent + 3, 6)
  turned.forEach((v, i) => assert.ok(Math.abs(v - [...twist, ...plane][i]) < 1e-6, `${i}: ${v}`))
  const [tx, ty, tz, px, py, pz] = turned
  assert.ok(Math.abs(length3(tx, ty, tz) - 1) < 1e-6 && Math.abs(length3(px, py, pz) - 1) < 1e-6)
  assert.ok(Math.abs(tx * px + ty * py + tz * pz) < 1e-6, 'still square')
  const plain = new Float32Array(words().words.buffer)
  assert.deepEqual(
    spine(floats, AT.jointOnPart, 9),
    spine(plain, AT.jointOnPart, 9),
    'the part keeps its own',
  )
  assert.deepEqual(
    spine(floats, AT.jointOnParent, 3),
    spine(plain, AT.jointOnParent, 3),
    'the place kept',
  )
})

test("a joint's soft limit is written after the side; none is a margin of 0", () => {
  const soft = { margin: 0.2, frequency: 5, damping: 0.75 }
  const { floats } = words({ soft })
  assert.deepEqual(spine(floats, AT.soft, 3), [Math.fround(0.2), 5, 0.75])
  assert.equal(AT.soft + 3, AT.was, 'the body it goes on from after it')
  assert.deepEqual(spine(words().floats, AT.soft, 3), [0, 0, 0])
})

test("the body a part goes on from is its word before its flesh's: none (NO_INDEX) unless given, else the engine id given at its rank", () => {
  assert.equal(AT.was + 1, AT.flesh, "before its flesh's mass")
  assert.equal(words().words[SPINE * RAGDOLL_PART_WORDS + AT.was], NO_INDEX, 'none by default')
  const { model, asset } = humanoid()
  const rig = createRagdollRig(skeletonOf(model), asset, 1, model)
  const now = new Float32Array(asset.parts.length * PART_POSE_WORDS)
  const was = asset.parts.map((_, k) => 1000 + k)
  const out = rig.words(
    asset.parts.map((_, k) => k),
    now,
    now,
    was,
  )
  for (let k = 0; k < asset.parts.length; k++)
    assert.equal(out[k * RAGDOLL_PART_WORDS + AT.was], 1000 + k, `part ${k}`)
})

test("a part's flesh is its last word: the asset's own mass, where its mass is the one it is simulated at, held near its parent's", () => {
  assert.equal(AT.flesh + 1, RAGDOLL_PART_WORDS, 'the last of a part')
  const { asset } = humanoid()
  const { floats } = words()
  const at = (k: number, word: number) => floats[k * RAGDOLL_PART_WORDS + word]
  asset.parts.forEach((part, k) =>
    assert.equal(at(k, AT.flesh), Math.fround(part.mass), `part ${k}'s flesh`),
  )
  // The upper arm's 2.2 kg hangs from a chest of 12: simulated within twice the chest's, it weighs
  // more than its flesh — what its bone's thickness is read by (`fracture.density`) is the flesh's.
  const arm = asset.parts.findIndex((p) => p.role === 'upperArm')
  assert.ok(
    at(arm, AT.mass) > at(arm, AT.flesh) * 1.5,
    `its upper arm simulated at ${at(arm, AT.mass)} kg, its flesh ${at(arm, AT.flesh)}`,
  )
})
