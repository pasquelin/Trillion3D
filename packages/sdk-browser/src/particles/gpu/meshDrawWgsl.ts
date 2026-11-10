// A pool drawn as a mesh a particle (`ParticleBirth.mesh`), as Niagara's mesh renderer instances an
// emitter's mesh at each particle (`NiagaraMeshVertexFactory.ush`): the mesh's corners, three a
// triangle, read by the vertex index from a table of its own (`meshDraw.ts`), scaled by the
// particle's size — its height by its aspect — and turned: tumbling about an axis drawn at its birth
// by its rotation and spin, or its x axis along its velocity, turning about it.
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { rotateByQuaternion } from '../../../../math/src/wgsl/quaternion.ts'
import { DIVISOR_FLOOR } from '../../../../math/src/wgsl/constants.ts'
import type { DrawModules } from './moduleSet.ts'
import { BIRTH_RANDOM_WGSL, sphereDirection } from './spawnWgsl.ts'
import { BIRTH_OF_WGSL } from './flipbookWgsl.ts'

/** The binding of a mesh's corners in the draw's group. */
export const MESH_CORNERS_BINDING_TEXT = `@group(0) @binding(7) var<storage, read> corners: array<vec4f>;`

/** The turn of a slot's mesh by `angle`: about an axis its birth draws (the hash's stream 5, as its
 *  newborn's draws), or from x onto its velocity `heading`, then about it. */
const meshTurnWgsl = (facing: Exclude<DrawModules['mesh'], 'none'>) =>
  wgslBlock(
    `meshTurnWgsl(${facing})`,
    [BIRTH_RANDOM_WGSL, BIRTH_OF_WGSL, sphereDirection, DIVISOR_FLOOR],
    `
fn about(axis: vec3f, angle: f32) -> vec4f { return vec4f(axis * sin(0.5 * angle), cos(0.5 * angle)); }
fn times(a: vec4f, b: vec4f) -> vec4f {
  return vec4f(a.w * b.xyz + b.w * a.xyz + cross(a.xyz, b.xyz), a.w * b.w - dot(a.xyz, b.xyz));
}
fn meshTurn(slot: u32, heading: vec3f, angle: f32) -> vec4f {${
      facing === 'tumble'
        ? `
  let draws = unitsOf(birthWords(birthOf(slot), draw.seed, 5u));
  return about(sphereDirection(draws.xy), angle);`
        : `
  let pace = length(heading);
  let x = select(vec3f(1, 0, 0), heading / pace, pace > DIVISOR_FLOOR);
  let arc = select(normalize(vec4f(cross(vec3f(1, 0, 0), x), 1.0 + x.x)), vec4f(0, 1, 0, 0), x.x < -0.9999);
  return times(about(x, angle), arc);`
    }
}`,
  )

/** The vertex stage's text of a mesh, `dead` what it returns for a corner drawn nowhere, `look` the
 *  look's text (its growth, angle and colour): corner `v` of the slot's mesh, scaled by its size, its
 *  height by its aspect, turned, at the particle. */
export const meshVertexText = (m: DrawModules, dead: string, look: string) => `
  let slot = ${m.sorted ? 'sorted.slots[i]' : 'state.window.first + i'};
  let p = state.particles[slot];
  var o: Out;
  o.at = vec4f(2, 2, 2, 1);
  if (!(p.position.w < p.velocity.w)) { return ${dead}; }
  let life = p.position.w / p.velocity.w;${look}
  let corner = corners[v].xyz * vec3f(p.shape.x, p.shape.y, p.shape.x) * grow;
  o.local = p.position.xyz + rotateByQuaternion(meshTurn(slot, p.velocity.xyz, angle), corner);
  o.at = draw.clip * vec4f(o.local, 1);`

/** What the mesh's vertex stage lists: the turn, the quaternion's rotation. */
export const meshDecls = (m: DrawModules) =>
  m.mesh === 'none' ? [] : [meshTurnWgsl(m.mesh), rotateByQuaternion]
