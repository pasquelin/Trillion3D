// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, is none of the ground
// of: a slat over its hand — a bed's rail, a bench's slat, a shelf's board —, still, the top of a
// low table of one body whose leg its hand leans on, a slat it is carried under or pressed up
// into. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { writeRagdollPose } from '../../../../sdk-core/src/physics/ragdoll/ragdollCommands.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { fromArrays } from '../../../../sdk-core/src/world/geometry/builder.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  alongArm,
  armTop,
  boxAt,
  carriedInto,
  GAP,
  HAND,
  laidArm,
  setOnGround,
  topOf,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import { capsuleNow, mm, SINK, surfaceOf } from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** A slat's thickness, m — a bed's rail, a bench's slat, a shelf's board —, and how far its
 *  underside lies over the arm's top (`armTop`): a centimetre, clear of every part of it. Its top
 *  lies within a forearm's height over where the arm's sweeps start: low furniture a body gets up
 *  under or against. */
const SLAT = 0.03
const CLEAR = 0.01

/** A slat over `ragdoll`'s hand alone, its underside `CLEAR` over the arm's top: from the hand's
 *  middle out past its end, and either side of it, by a slat's thickness — over the hand more than
 *  beside it, over none of its upper arm —: its size and centre. */
function slatOver(ragdoll: Ragdoll) {
  const { hand, way } = alongArm(ragdoll)
  const along = hand.halfHeight + hand.radius + SLAT
  const centre = hand.centre.clone().addScaledVector(way, along / 2)
  const at = [centre.x, armTop(ragdoll) + CLEAR + SLAT / 2, centre.z]
  return { size: [along, SLAT, 2 * (hand.radius + SLAT)], at }
}

/** A static slat over `ragdoll`'s hand alone (`slatOver`): its mesh and its surface. */
function slatOverHand(world: World, ragdoll: Ragdoll) {
  const { size, at } = slatOver(ragdoll)
  return boxAt(world, size, at, 0, 'slat')
}

test('a slat over its hand, its underside a centimetre over the arm’s top: set on its ground, its targets still, the arm stays down — never raised onto the slat, no part of it in it', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const slat = slatOverHand(world, ragdoll)
  setOnGround(world, arm)
  const { written, most, deepest } = watchArm(world, ragdoll, pose, [slat.surface], 30)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(most < SINK, `it rose ${mm(most)} mm, toward the slat's top over its hand`)
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the slat`)
})

/** A static body of triangles made of the boxes `parts`, each its size and centre, m: one body, as
 *  a mesh's furniture is — a bench, a low table, a pallet, a bed's frame —; its mesh. */
function oneBody(
  world: World,
  parts: readonly { size: readonly number[]; at: readonly number[] }[],
) {
  const [positions, normals, uvs, indices] = [[], [], [], []] as number[][]
  for (const { size, at } of parts) {
    const geometry = box(size[0], size[1], size[2])
    const first = positions.length / 3
    const corners = geometry.getAttribute('position')!.array
    for (let i = 0; i < corners.length; i++) positions.push(corners[i] + at[i % 3])
    appendAll(normals, geometry.getAttribute('normal')!.array)
    appendAll(uvs, geometry.getAttribute('uv')!.array)
    for (const corner of geometry.getIndex()!.array) indices.push(first + corner)
  }
  const mesh = new Mesh(fromArrays(positions, normals, uvs, indices), new Material('meshStandard'))
  mesh.physics = { type: 'static', shape: { type: 'triangles' } }
  world.scene.add(mesh)
  return mesh
}

/** How far its hand leans into the leg of what it lies against, m: a centimetre — as a body at rest
 *  sinks into what it rests on, within the world's slop. */
const LEANS = 0.01

/** A low table of one body over `ragdoll`'s hand — a bench, a pallet, a bed's frame —, of
 *  triangles: its top the slat over the hand (`slatOver`), and under that top's near end a leg a
 *  slat's thickness square, from the ground up to it, beside the hand, the hand leaning into it by
 *  `LEANS`: its top's surface. */
function tableOverHand(world: World, ragdoll: Ragdoll) {
  const top = slatOver(ragdoll)
  const { hand, way } = alongArm(ragdoll)
  const tall = top.at[1] - SLAT / 2
  const near = hand.centre.clone().addScaledVector(way, SLAT / 2)
  const beside = hand.centre.z + hand.radius - LEANS + SLAT / 2
  oneBody(world, [top, { size: [SLAT, tall, SLAT], at: [near.x, tall / 2, beside] }])
  return surfaceOf("table's top", top.size, top.at)
}

test('leaning on the leg of a low table of one body, its top a slat over its hand a centimetre over the arm’s top: set on its ground, its targets still, the arm stays down — never raised onto the top, no part of it in it', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const top = tableOverHand(world, ragdoll)
  setOnGround(world, arm)
  const { written, most, deepest } = watchArm(world, ragdoll, pose, [top], 30)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most < SINK,
    `leaning on its leg, it rose ${mm(most)} mm toward the table's top over its hand`,
  )
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the table's top`)
})

/** The arm carried along the ground under the edge of a slat `gap` past its hand's end, its
 *  underside `CLEAR` over the arm's top (`carriedInto`): it passes under it, never raised onto it,
 *  no part of it in it. */
async function passesUnderSlat(gap: number) {
  const { written, most, deepest } = await carriedInto([0.4, SLAT, 0.4], 0, CLEAR, gap)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most < SINK,
    `carried under the edge of a slat ${mm(gap)} mm past its hand, it rose ${mm(most)} mm onto the slat`,
  )
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the slat`)
}

test('carried along the ground under the edge of a slat, its underside a centimetre over the arm’s top, the arm passes under it: never raised onto it, no part of it in it', async () => {
  await passesUnderSlat(GAP)
})

/** How far past its hand's end, m, a slat lies that the arm's carry — a centimetre a frame — reaches
 *  between two frames: three and a half of them. No frame sets the end of a part at its edge; each
 *  part comes under it partway through a step, its upper arm's round end late in the carry, its
 *  sweep's start coming down on the slat's top edge. */
const BETWEEN_FRAMES = 0.035

test('carried under the edge of a slat its parts reach between two frames, its underside a centimetre over the arm’s top: never raised onto it, no part of it in it', async () => {
  await passesUnderSlat(BETWEEN_FRAMES)
})

/** How far under the slat's top its hand's top is pressed, m: half a centimetre — within the
 *  centimetre over the top of where a part stood that its sweep starts from, which comes down on
 *  the slat's top —, its lowest point still under the slat's underside by most of its height. */
const PRESSED = 0.005

test('its hand pressed up into the underside of a slat over it — its targets raised over half a second until its hand’s top lies just under the slat’s top, then held —: the arm is never raised onto the slat', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const slat = slatOverHand(world, ragdoll)
  const rise = armTop(ragdoll) + CLEAR + SLAT - PRESSED - topOf(capsuleNow(ragdoll, HAND))
  setOnGround(world, arm)
  const targets = pose.slice()
  const frames = Math.round(0.5 / STEP)
  const { written, most } = watchArm(world, ragdoll, targets, [slat.surface], frames + 10, (f) => {
    if (f > frames) return
    const up = (rise * f) / frames
    for (let at = 1; at < targets.length; at += PART_POSE_WORDS) targets[at] = pose[at] + up
    writeRagdollPose(world.writer, arm.id, 1, targets)
  })
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most < SINK,
    `pressed up into the slat's underside, it rose ${mm(most)} mm onto the slat's top`,
  )
})
