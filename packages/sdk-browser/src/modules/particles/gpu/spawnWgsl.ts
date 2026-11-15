// A newborn particle, drawn on the GPU (`particlesWgsl.ts`): its place in the emitter's shape, its
// motion in the cone and along the shape's outward direction, its look — every draw a word of the
// hash of its birth number and the pool's seed, so the processor touches no particle.
import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { TWO_PI } from '../../../../../math/src/wgsl/constants.ts'
import { mixWord } from '../../../../../math/src/wgsl/sampling.ts'
import { rotateByQuaternion } from '../../../../../math/src/wgsl/quaternion.ts'
import type { ParticleShape } from '../../../../../sdk-core/src/modules/particles/particleModules.ts'

/** A shape's kind, the module the step compiles. */
export type ShapeKind = ParticleShape['kind']

/** Four words of the hash of birth `n`, seed `seed`, stream `stream` — the engine's one integer
 *  hash (`mixWord`), chained over the three, then once a word —, and one of them as a share of one
 *  in [0, 1), its top 24 bits. */
export const BIRTH_RANDOM_WGSL = wgslBlock(
  'BIRTH_RANDOM_WGSL',
  [mixWord],
  `
fn birthWords(n: u32, seed: u32, stream: u32) -> vec4u {
 let key = mixWord(n ^ mixWord(seed ^ (stream * 0x9e3779b9u)));
 return vec4u(mixWord(key), mixWord(key ^ 0x85ebca6bu), mixWord(key ^ 0xc2b2ae35u), mixWord(key ^ 0x27d4eb2fu));
}
fn unitOf(word: u32) -> f32 { return f32(word >> 8u) * (1.0 / 16777216.0); }
fn unitsOf(words: vec4u) -> vec4f { return vec4f(words >> vec4u(8u)) * (1.0 / 16777216.0); }`,
)

/** A unit direction from two shares of one: uniform over the sphere. */
export const sphereDirection = wgslFn(
  'sphereDirection',
  [TWO_PI],
  `fn sphereDirection(u: vec2f) -> vec3f {
 let z = 1.0 - 2.0 * u.x;
 let r = sqrt(max(0.0, 1.0 - z * z));
 let a = TWO_PI * u.y;
 return vec3f(r * cos(a), z, r * sin(a));
}`,
)

/** Each shape's birthplace and outward direction from four shares of one `u`, in the emitter's
 *  frame before the offset: `Born.place` and `Born.normal` (unit, or zero where none). `params.shape`
 *  holds its sizes: a box's full size and its surface switch; a sphere's radius and switch; a
 *  cylinder's radius, height and switch; a disc's radius and inner radius; a mesh's triangle
 *  count. */
const SHAPE_TEXT: Record<ShapeKind, string> = {
  point: `fn shapeBirth(u: vec4f) -> Born { return Born(vec3f(0.0), sphereDirection(u.xy)); }`,
  box: `fn shapeBirth(u: vec4f) -> Born {
 let size = params.shape.xyz;
 var place = (u.xyz - 0.5) * size;
 if (params.shape.w != 0.0) {
  // A pair of faces by its area — x's span y·z, y's x·z, z's x·y —, then one face of the pair by
  // the half of that area u.w falls in.
  let areas = vec3f(size.y * size.z, size.x * size.z, size.x * size.y);
  let pick = u.w * (areas.x + areas.y + areas.z);
  if (pick < areas.x) { place.x = select(-0.5, 0.5, 2.0 * pick >= areas.x) * size.x; }
  else if (pick < areas.x + areas.y) { place.y = select(-0.5, 0.5, 2.0 * (pick - areas.x) >= areas.y) * size.y; }
  else { place.z = select(-0.5, 0.5, 2.0 * (pick - areas.x - areas.y) >= areas.z) * size.z; }
 }
 return Born(place, select(vec3f(0.0), normalize(place), dot(place, place) > 0.0));
}`,
  sphere: `fn shapeBirth(u: vec4f) -> Born {
 let normal = sphereDirection(u.xy);
 let r = params.shape.x * select(pow(u.z, 1.0 / 3.0), 1.0, params.shape.y != 0.0);
 return Born(normal * r, normal);
}`,
  cylinder: `fn shapeBirth(u: vec4f) -> Born {
 let a = TWO_PI * u.y;
 let normal = vec3f(cos(a), 0.0, sin(a));
 let r = params.shape.x * select(sqrt(u.x), 1.0, params.shape.z != 0.0);
 return Born(normal * r + vec3f(0.0, (u.z - 0.5) * params.shape.y, 0.0), normal);
}`,
  disc: `fn shapeBirth(u: vec4f) -> Born {
 let a = TWO_PI * u.y;
 let normal = vec3f(cos(a), 0.0, sin(a));
 let inner = params.shape.y * params.shape.y;
 return Born(normal * sqrt(mix(inner, params.shape.x * params.shape.x, u.x)), normal);
}`,
  mesh: `fn shapeBirth(u: vec4f) -> Born {
 // A triangle by its area through the alias table (\`meshShape.ts\`): a slot by u.w, its own triangle
 // below its share, its alias above.
 let count = u32(params.shape.x);
 let pick = u.w * f32(count);
 let slot = min(u32(pick), count - 1u);
 let head = tables[meshBase + slot * 3u];
 let t = select(slot, bitcast<u32>(tables[meshBase + slot * 3u + 1u].w), fract(pick) >= head.w);
 let a = tables[meshBase + t * 3u].xyz;
 let b = tables[meshBase + t * 3u + 1u].xyz;
 let c = tables[meshBase + t * 3u + 2u].xyz;
 // Uniform over the triangle: the root of one share along the median.
 let s = sqrt(u.x);
 let normal = cross(b - a, c - a);
 return Born(a * (1.0 - s) + b * (s * (1.0 - u.y)) + c * (s * u.y), select(vec3f(0.0), normalize(normal), dot(normal, normal) > 0.0));
}`,
}

/** Where a mesh shape's triangles start among its arena's tables (`Step.mesh`), set by the step
 *  from the pool's words: three `vec4f` a triangle, its corners, the first's `w` its share of the
 *  alias slot, the second's its alias (`meshShape.ts`). */
export const MESH_BASE_TEXT = `var<private> meshBase: u32 = 0u;`

/** The newborn of birth number `n` at share `t` of the step: its shape's place turned by the
 *  emitter's orientation from where the emitter stood at `t` — between where the last step left it
 *  and where it is —, a cone's speed and a normal speed, the emitter's velocity share, its lifetime,
 *  size, rotation, spin and colour each from its range. A local-space pool's step stands still at
 *  zero, unturned, and inherits nothing: its particles are kept in the emitter's frame. */
export const spawnWgsl = (shape: ShapeKind) =>
  wgslBlock(
    `spawnWgsl(${shape})`,
    [BIRTH_RANDOM_WGSL, sphereDirection, rotateByQuaternion, TWO_PI],
    `
struct Born { place: vec3f, normal: vec3f }
${SHAPE_TEXT[shape]}
fn spawned(n: u32, t: f32, s: Step) -> Particle {
 let shapeUnits = unitsOf(birthWords(n, s.seed, 0u));
 let motion = unitsOf(birthWords(n, s.seed, 1u));
 let look = unitsOf(birthWords(n, s.seed, 2u));
 let born = shapeBirth(shapeUnits);
 let cosine = 1.0 - motion.x * (1.0 - params.cosSpread);
 let sine = sqrt(max(0.0, 1.0 - cosine * cosine));
 let turn = TWO_PI * motion.y;
 let cone = sine * cos(turn) * params.coneU + sine * sin(turn) * params.coneV + cosine * params.coneAxis;
 let velocity = cone * mix(params.speed.x, params.speed.y, motion.z) + born.normal * mix(params.normalSpeed.x, params.normalSpeed.y, look.w);
 let place = mix(s.stood, s.stands, t) + rotateByQuaternion(s.orientation, born.place + params.offset);
 let size = mix(params.size.x, params.size.y, look.x);
 return Particle(
  vec4f(place, 0.0),
  vec4f(rotateByQuaternion(s.orientation, velocity) + s.inherit, mix(params.lifetime.x, params.lifetime.y, motion.w)),
  vec4f(size, size * params.aspect, mix(params.rotation.x, params.rotation.y, look.y), mix(params.spin.x, params.spin.y, look.z)),
  mix(params.colorA, params.colorB, unitOf(birthWords(n, s.seed, 3u).x)));
}`,
  )
