// An awake body carried in another's arms holds on (`ragdollActs.h` law 15, `ragdollActsBodies.cpp`
// holdOn): its hand nearer the carrier's chest reaches round for the carrier's far shoulder — its
// reach its grab's own, posed by no carried pose over it — and grips it, the hand and the shoulder
// chosen once and kept while it holds. Realism: a child lifted in an adult's arms puts an arm round
// their shoulders and keeps it there. Lengths in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { othersOf } from './ragdollBehaviourBodies.fixture.ts'
import { frames } from './ragdollBehaviourBody.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How long the carrier takes it up and holds it, s; how many times its hand may close on what
 *  carries it: once, and once more past a grip given and taken again. */
const CARRIED = 8
const CLOSES = 2

test('lifted in the arms of a strong carrier, an awake body grips the carrier with one hand and keeps that grip', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('carryBody'))
  ragdoll.tuning = { carryBody: { lift: 1.5 } }
  const other = othersOf(ragdoll)!.bodies[0]
  other.mode = 'active'
  other.act('carried', { value: 1 })
  ragdoll.perform('carryBody', { object: other.part('pelvis'), speed: 0 })
  let [closes, was, borne] = [0, false, false]
  for (let f = 0; f < frames(CARRIED); f++) {
    world.run(1)
    const grips = other.is('gripping')
    if (grips && !was) closes++
    was = grips
    borne = borne || other.is('carried')
  }
  const told = `borne ${borne}, its hand closed ${closes} times, gripping at the end ${was}`
  assert.ok(borne, `it was never borne: ${told}`)
  assert.ok(was && closes >= 1, `it holds on to its carrier: ${told}`)
  assert.ok(closes <= CLOSES, `its hug's shoulder chosen once: ${told}`)
})
