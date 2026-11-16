// A particle's collision with the scene's depth, as Unreal's GPU particles collide
// (`ParticleSimulationShader.usf`, `CollideWithDepthBuffer`, its improved test,
// `IMPROVED_DEPTH_BUFFER_COLLISION`, the depth buffer collision Niagara's GPU module keeps): the depth
// where the particle heads, one radius ahead of it, read back into the pool's frame, within the
// image drawn at the depth's top left; the plane of that point and two neighbours; the sphere of the
// particle's radius reaching it within the step bounces, stops or dies; one behind it before the
// move and after dies.
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { DIVISOR_FLOOR, FAR_VALUE } from '../../../../../math/src/wgsl/constants.ts'

/** The group of the scene's depth a colliding step reads, and of its sights — the view's clip
 *  from each pool's frame and its inverse (`SIGHT`), its set's from their first at a dynamic
 *  offset —; the pool stepped holds its own in `sight`. */
export const DEPTH_GROUP = 1
export const DEPTH_BINDING_TEXT = `@group(${DEPTH_GROUP}) @binding(0) var sceneDepth: texture_depth_2d;
@group(${DEPTH_GROUP}) @binding(1) var<storage, read> sights: array<Sight>;
var<private> sight: Sight;`

/** The scene's point at depth texel `texel` of the image drawn `size` texels at the depth's top
 *  left (`Step.drawnWidth`, `drawnHeight`), clamped within it, in the pool's frame (`Sight.unclip`),
 *  and its clip `w` (`Sight.clip`): where the depth holds no surface (the sky's, at infinity), a `w`
 *  past every bound (`FAR_VALUE`) — as Unreal's sky depth —, so a particle under the sky or beside
 *  it collides with nothing. */
export const SCENE_POINT_WGSL = wgslBlock(
  'SCENE_POINT_WGSL',
  [DIVISOR_FLOOR, FAR_VALUE],
  `
fn scenePoint(texel: vec2i, size: vec2f, s: Step) -> vec4f {
  let at = clamp(texel, vec2i(0), vec2i(size) - 1);
  let ndc = vec2f(1.0, -1.0) * ((vec2f(at) + 0.5) / size * 2.0 - 1.0);
  let h = sight.unclip * vec4f(ndc, textureLoad(sceneDepth, at, 0), 1.0);
  if (abs(h.w) <= DIVISOR_FLOOR) { return vec4f(0.0, 0.0, 0.0, FAR_VALUE); }
  let p = h.xyz / h.w;
  return vec4f(p, (sight.clip * vec4f(p, 1.0)).w);
}`,
)

/**
 * The collision of the move of a step, a statement on `x` (the place the move reached), `v` (the
 * velocity), `dead`, and `dt`, the particle's place before the move `p.position.xyz`: the depth one
 * radius — the sprite's half width times `params.collide.z`, plus `params.collide.w` — ahead along
 * the move, within `params.collideBounds` of the particle's own along the view and of its two
 * neighbours' (a silhouette's edge is no plane); the plane through it, facing the view. As Unreal's
 * improved test: a sphere whose far side is in front of the plane before the move and whose near
 * side reaches it after, heading to it, takes the reflected velocity — its part along the plane
 * times `params.collide.y` (one less the friction), its part across reversed times
 * `params.collide.x` (the restitution) —, moves to where its near side meets the plane, then on with
 * it for the rest of the step (Unreal's own placement moves it along the normal by its distance, the
 * wrong way: not followed); `params.collideKill` kills it there. One wholly behind the plane before
 * the move and after dies.
 */
export const COLLISION_TEXT = /* wgsl */ `{
  let x0 = p.position.xyz;
  let moved = x - x0;
  let reach = length(moved);
  let radius = p.shape.x * params.collide.z + params.collide.w;
  let ahead = x0 + select(vec3f(0.0), moved / reach, reach > 0.0) * radius;
  let c = sight.clip * vec4f(ahead, 1.0);
  let ndc = c.xy / c.w;
  let size = vec2f(s.drawnWidth, s.drawnHeight);
  if (reach > 0.0 && c.w > 0.0 && all(abs(ndc) <= vec2f(1.0))) {
    let texel = vec2i((ndc * vec2f(0.5, -0.5) + 0.5) * size);
    let at = scenePoint(texel, size, s);
    let right = scenePoint(texel + vec2i(1, 0), size, s);
    let down = scenePoint(texel + vec2i(0, 1), size, s);
    let bounds = params.collideBounds;
    if (abs(at.w - c.w) < bounds && max(abs(right.w - at.w), abs(down.w - at.w)) <= bounds) {
      // The plane faces the view: against the axis its depth grows along (the clip's \`w\` row).
      let forward = vec3f(sight.clip[0].w, sight.clip[1].w, sight.clip[2].w);
      var n = normalize(cross(right.xyz - at.xyz, down.xyz - at.xyz));
      n = select(n, -n, dot(n, forward) > 0.0);
      let distance = dot(n, x0 - at.xyz);
      let toward = dot(n, moved);
      // Unreal's \`d_back\` and \`d_front\`: the far side before the move, the near side after it.
      let rear = distance + radius;
      let lead = distance + toward - radius;
      if (rear >= 0.0 && lead <= 0.0 && toward < 0.0) {
        let mean = moved / dt;
        let across = dot(mean, n) * n;
        v = params.collide.y * (mean - across) - params.collide.x * across;
        // A particle about on the plane does not jump to it.
        let front = select(0.0, (distance - radius) / -toward, toward <= -0.01);
        x = x0 + moved * front + v * (1.0 - front) * dt;
        dead = dead || params.collideKill != 0.0;
      } else if (rear < 0.0 && lead < 0.0) {
        dead = true;
      }
    }
  }
 }`
