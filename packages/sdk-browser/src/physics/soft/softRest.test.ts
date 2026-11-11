// A soft body made again from its geometry — at another scale, or by a session opened again on new
// envelopes — rests in the shape the page gave it, not in the one its body last drew it bent into
// (`drawSoft` writes the simulated places into the geometry's positions).
import test from 'node:test'
import assert from 'node:assert/strict'
import { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type { SoftBodyOptions } from '../../../../sdk-core/src/physics/soft/soft.ts'
import { plane } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Bodied } from '../bodies/bodied.ts'
import { addSoftBody } from './softBodies.ts'

/** The SOFT command words `mesh`'s body is made with, in slot 2, from its geometry as it stands. */
function made(mesh: Bodied) {
  const writer = new CommandWriter()
  const pose = { position: [0, 1, 0], quaternion: [0, 0, 0, 1] }
  addSoftBody(writer, mesh, pose, { x: 1, y: 1, z: 1 }, () => 2, [], 0, PHYSICS_STEP)
  const words = writer.take()
  return Array.from(words.subarray(words.indexOf(OP.soft)))
}

test('a soft body made again rests in its page’s shape, not in the one it was drawn bent into', () => {
  const cloth = new Mesh(plane(1, 1, 3, 3), new Material('meshStandard'))
  cloth.physics = { type: 'cloth' } as SoftBodyOptions
  const mesh = cloth as Bodied
  const first = made(mesh)
  const positions = mesh.geometry.getAttribute('position')!.array as Float32Array
  positions.forEach((value, i) => (positions[i] = value + (i % 3 === 1 ? -0.3 : 0.1)))
  assert.deepEqual(made(mesh), first, 'its rest shape the first one read')
  // New positions given by the page are a new shape: read anew.
  mesh.geometry = plane(2, 2, 3, 3)
  assert.notDeepEqual(made(mesh), first)
})
