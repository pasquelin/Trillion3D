import { matrixAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { GUIDE_CORNER_WGSL } from './guideCorner.ts'
import { wgslProgram } from '../../../math/src/wgsl/assemble.ts'
import { clampToExtent, surfaceSlopeOf } from '../../../math/src/wgsl/sampling.ts'

/**
 * The guide program: every instance is a segment `a → b` (a point is a segment of zero length)
 * drawn as a quad `width` CSS pixels wide on the screen — `width × pixelRatio` of the image's
 * pixels, as every line of the engine counts it — capped half a width past each end, so a dot is a
 * square of that side. Its corners are the engine's line
 * corners (`lineClip`, `../visibility/shader/lineWgsl.ts`): a corner behind the near plane slides
 * onto it along the segment, in the engine's reversed depth. Depth is the ends', interpolated:
 * the scene in front hides a guide, and the guide writes no depth of its own.
 */

/** Floats of the view uniform: the matrix, the viewport and the image's jitter in pixels, the
 *  pixel ratio, the size the scene depth was drawn at (padded to the uniform's sixteen bytes). */
export const GUIDE_UNIFORM_FLOATS = 24

/**
 * Writes the view uniform: `viewProjection` times the translation to `anchor`, in double
 * precision, so the instances' anchor-relative positions keep their detail far from the origin.
 * `pixelRatio` is the host's, read each frame, which a guide's CSS width is multiplied by.
 */
export function writeGuideView(
  into: Float32Array,
  viewProjection: ArrayLike<number>,
  anchor: ArrayLike<number>,
  width: number,
  height: number,
  pixelRatio: number,
  jitter: ArrayLike<number> = [0, 0],
  scene: ArrayLike<number> = [width, height],
) {
  matrixAtRenderOrigin(into, viewProjection, anchor)
  into[16] = width
  into[17] = height
  into[18] = jitter[0]!
  into[19] = jitter[1]!
  into[20] = pixelRatio
  into[22] = scene[0]
  into[23] = scene[1]
  return into
}

export const GUIDE_WGSL = wgslProgram(
  `
struct View { matrix: mat4x4f, viewport: vec4f, pixelRatio: f32, scene: vec2f };
@group(0) @binding(0) var<uniform> view: View;
struct Out { @builtin(position) position: vec4f, @location(0) color: vec4f };
@vertex fn vertexMain(@builtin(vertex_index) k: u32, @location(0) a: vec3f, @location(1) b: vec3f,
    @location(2) color: vec4f, @location(3) width: f32) -> Out {
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  var out: Out;
  out.color = color;
  out.position = guideCorner(view.matrix * vec4f(a, 1.0), view.matrix * vec4f(b, 1.0), corners[k],
    width, view.viewport.xy, view.pixelRatio);
  return out;
}
@group(0) @binding(1) var sceneDepth: texture_depth_2d;
fn sceneAt(p: vec2i) -> f32 {
  return textureLoad(sceneDepth, clampToExtent(p, vec2i(view.scene)), 0);
}
// The scene's depth step across a texel along \`axis\`, signed: the side that continues it.
fn slopeAlong(p: vec2i, axis: vec2i, centre: f32) -> f32 {
  return surfaceSlopeOf(centre, sceneAt(p - axis), sceneAt(p + axis), sceneAt(p - 2 * axis), sceneAt(p + 2 * axis));
}
// The least depth a guide at the point \`at\` of the picture, unjittered, must reach to show. The
// guide draws at the display; the scene depth may be drawn below it, in the top-left \`view.scene\`
// of its target, jittered: the jitter moves the picture by its x across and its y up, so the point
// lies at \`at\` plus that in the drawn texels, in the texel under it, as the resolve finds it. The
// texel's depth is carried along the surface's slopes from its centre to that point, half a texel
// at most (the edge texel of the picture standing for what lies past it), so that a guide lying on
// a surface — a grid on a floor — compares the same in every image, whatever the jitter or its
// pixel within the texel; less half a texel's step, and a part in a million, of slack. The limit
// never passes the texel's own depth: the carry gains half a step at most, the slack takes it back,
// and the part in a million of the depth and of that half step is more than f32 rounds. A guide at
// \`depth\` in front of the texel shows whatever the slopes: it is answered that depth, unread past it.
fn guideDepthLimit(at: vec2f, depth: f32) -> f32 {
  let drawn = at + vec2f(view.viewport.z, -view.viewport.w);
  let p = clampToExtent(vec2i(floor(drawn)), vec2i(view.scene));
  let scene = sceneAt(p);
  if (depth >= scene) { return scene; }
  let slope = vec2f(slopeAlong(p, vec2i(1, 0), scene), slopeAlong(p, vec2i(0, 1), scene));
  let carry = clamp(drawn - vec2f(p) - vec2f(0.5), vec2f(-0.5), vec2f(0.5));
  let there = scene + dot(slope, carry);
  return there - 0.5 * (abs(slope.x) + abs(slope.y)) - 1e-6 * there;
}
// Reversed depth: the greater is nearer; the scene in front, beyond the slack, hides the guide.
@fragment fn fragmentMain(in: Out) -> @location(0) vec4f {
  if (in.position.z < guideDepthLimit(in.position.xy * (view.scene / view.viewport.xy), in.position.z)) { discard; }
  return in.color;
}
`,
  [GUIDE_CORNER_WGSL, clampToExtent, surfaceSlopeOf],
)
