// Where a moving body wants ground (`moversOf`): around its origin, as far as the shape it collides
// with reaches from there (`reachOf`) — never what it draws —, plus a second of its travel.
// Realism: a raft of two pontoons 4 m long, a group, its origin a metre from a seam of the streamed
// ground, needs the tile past the seam under the far end of its pontoons, as a mesh of its size
// does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { length3 } from '../../../../math/src/vector/vector.ts'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { PhysicsHost } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import {
  DEFAULT_PHYSICS_BUDGET,
  PHYSICS_STEP,
  type PhysicsOption,
} from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createPhysicsPoses } from '../poses.ts'
import { moversOf, moversWalk, wantedNear, type Model, type Placed } from '../tiles/tilePlace.ts'
import { nodeMove, type CookedMadeBody } from '../cooked/cookedBodies.ts'
import { SHAPE } from '../../../../sdk-core/src/physics/layout.ts'
import type { ResolvedShape } from '../../../../sdk-core/src/physics/shape.ts'
import { createBodySlots } from './bodySlots.ts'
import type { Bodied } from './bodied.ts'
import { createPhysicsBodies } from './bodies.ts'

/** How far around its origin `node`, made a still body of `physics` alone in a scene, wants
 *  ground (`moversOf`). */
function wantedAround(node: Mesh | Group, physics: PhysicsOption) {
  const scene = new Group()
  const budget = { ...DEFAULT_PHYSICS_BUDGET, bodies: 4 }
  const { state } = createPhysicsPoses(budget.bodies, scene)
  const host = {} as PhysicsHost
  const pace = { fixedStep: PHYSICS_STEP }
  const bodies = createPhysicsBodies(new CommandWriter(), budget, host, scene, state, pace)
  node.physics = physics
  scene.add(node)
  bodies.add(node as Bodied)
  const out: number[] = []
  assert.equal(
    moversOf(bodies.slots, bodies.state.velocity, moversWalk(out)),
    4,
    'one body wants ground',
  )
  return out[3]
}

const near = (a: number, b: number, what: string) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${what}: ${a}, not ${b}`)
const crate = () => new Mesh(box(1, 1, 1), new Material('meshStandard'))

test('a moving group wants ground as far as its declared shape reaches: a compound’s farthest part, a box’s corner — never nothing round its origin', () => {
  const pontoon = { type: 'box', halfExtents: [0.5, 0.2, 1] } as const
  const parts = [-1, 1].map((z) => ({ ...pontoon, position: [0, 0, z] as const }))
  const raft = wantedAround(new Group(), { type: 'dynamic', shape: { type: 'compound', parts } })
  near(raft, 1 + length3(0.5, 0.2, 1), 'the raft: its pontoon’s far corner')
  assert.ok(raft >= 2, 'past the seam a metre from its origin')
  const held = { type: 'box', halfExtents: [0.02, 0.07, 0.1] } as const
  const pistol = wantedAround(new Group(), { type: 'dynamic', shape: held })
  near(pistol, length3(0.02, 0.07, 0.1), 'a pistol: its box’s corner')
})

test('a moving mesh wants ground as far as its body reaches, not its drawing: a shape declared past its geometry, a hull off its origin; a box drawn as it collides as before', () => {
  const wide = { type: 'box', halfExtents: [2, 0.5, 0.5] } as const
  near(wantedAround(crate(), { type: 'dynamic', shape: wide }), length3(2, 0.5, 0.5), 'declared')
  const aside = new Mesh(box(1, 1, 1).translate(2, 0, 0), new Material('meshStandard'))
  const hull = wantedAround(aside, { type: 'dynamic', shape: { type: 'hull' } })
  near(hull, length3(2.5, 0.5, 0.5), 'its farthest vertex')
  near(wantedAround(crate(), 'dynamic'), length3(0.5, 0.5, 0.5), 'a unit crate: its half diagonal')
  const ball = { type: 'sphere', radius: 0.3 } as const
  const capsule = { type: 'capsule', halfHeight: 0.5, radius: 0.2 } as const
  const cylinder = { type: 'cylinder', halfHeight: 0.4, radius: 0.1, radiusBottom: 0.3 } as const
  near(wantedAround(crate(), { type: 'dynamic', shape: ball }), 0.3, 'a ball: its radius')
  near(wantedAround(crate(), { type: 'dynamic', shape: capsule }), 0.7, 'a capsule: its tip')
  near(wantedAround(crate(), { type: 'dynamic', shape: cylinder }), 0.5, 'a cylinder: its wide rim')
})

/** Where a compiled model's dynamic body moving `node` wants ground (`moversOf`), its shape
 *  `shape`, its subtree drawing `box` in its frame, of drawn radius `radius`, at unit scale. */
function nestedWants(node: Group, shape: ResolvedShape, radius: number, box?: number[]) {
  const slots = createBodySlots(4)
  const moves = nodeMove({ node, indices: [0], radius, box }, 1, shape, [1, 1, 1])
  slots.take({ model: {} as Model, body: { moves } as CookedMadeBody })
  const out: number[] = []
  assert.equal(moversOf(slots, new Float32Array(4 * 6), moversWalk(out)), 4, 'one body')
  return out
}

test('a compiled model’s lying mast whose origin is at its foot wants ground under its tip; a primitive as far as it is drawn, as before', () => {
  const node = new Group()
  node.rotation.set(0, 0, Math.PI / 2)
  // A cooked hull 20 m long, 40 cm wide, its origin at its foot, laid along -x: its drawn radius
  // about its middle, 10 m, would leave its tip over ground never loaded.
  const hull = { shape: SHAPE.cooked, size: [1, 1, 1] as [number, number, number], triangles: 0 }
  const movers = nestedWants(node, hull, length3(0.2, 10, 0.2), [-0.2, 0, -0.2, 0.2, 20, 0.2])
  // The tile under its tip, a metre wide, 19 to 20 m from its foot.
  const tip = { id: -1, box: new Float64Array([-20, -1, -1, -19, 0, 1]) } as unknown as Placed
  const at = new Float64Array(1)
  assert.ok(wantedNear(tip, [1e6, 0, 0], 1, movers, 4, at), `${movers[3]}: its tip’s tile`)
  assert.equal(at[0], 0, 'wanted as a mover’s, not by the eye')
  // A box primitive, its drawn radius 1 m past its collider's corner: as far as drawn, unchanged.
  const crate = {
    shape: SHAPE.box,
    size: [0.5, 0.5, 0.5] as [number, number, number],
    triangles: 0,
  }
  near(nestedWants(new Group(), crate, 1)[3], 1, 'a crate: its drawn radius')
})
