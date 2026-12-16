import { matrixAtRenderOrigin } from '../../../../math/src/projection/renderOrigin.ts'
import { GUIDE_CORNER_WGSL } from './guideCorner.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { sceneDepthLimit } from '../../../../math/src/wgsl/sampling.ts'

/**
 * The guide program: every instance is a segment `a → b` (a point is a segment of zero length) drawn
 * as a quad `width` CSS pixels wide on the screen — `width × pixelRatio` of the image's pixels, as
 * every line of the engine counts it — capped half a width past each end, so a dot is a square of
 * that side. Its corners are the engine's line corners (`lineClip`,
 * `../../visibility/shader/lineWgsl.ts`): a corner behind the near plane slides onto it along the
 * segment, in the engine's reversed depth. Depth is the ends', interpolated: the scene in front
 * hides a guide, and the guide writes no depth of its own. A face is a triangle of three corners
 * (`faceMain`), flat in its colour. In the foreground (`foregroundMain`) nothing of the scene hides
 * a guide: the guides of the foreground draw over the whole image, hiding one another by a depth of
 * their own.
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

/** The scene depth a guide is tested against, and the least depth a guide at the point \`at\` of
 *  the picture must reach to show: read by every guide program, whose uniform \`view\` holds the
 *  viewport, its jitter and the size the scene depth was drawn at as \`View\` lays them. */
export const GUIDE_DEPTH_LIMIT_WGSL = wgslBlock(
  'GUIDE_DEPTH_LIMIT_WGSL',
  [sceneDepthLimit],
  `@group(0) @binding(1) var sceneDepth: texture_depth_2d;
// The least depth a guide at the point \`at\` of the picture, unjittered, at \`depth\`, must reach to
// show (\`sceneDepthLimit\`): the scene depth drawn in the top-left \`view.scene\` texels of its
// target with the image's jitter (\`view.viewport.zw\`).
fn guideDepthLimit(at: vec2f, depth: f32) -> f32 {
  return sceneDepthLimit(sceneDepth, vec2i(view.scene), at, view.viewport.zw, depth);
}`,
)

export const GUIDE_WGSL = wgslProgram(
  `
struct View { matrix: mat4x4f, viewport: vec4f, pixelRatio: f32, scene: vec2f };
@group(0) @binding(0) var<uniform> view: View;
struct Out { @builtin(position) position: vec4f, @location(0) color: vec4f };
// Each end in its own colour, the quad shading from one to the other; a cap is its end's.
@vertex fn vertexMain(@builtin(vertex_index) k: u32, @location(0) a: vec3f, @location(1) b: vec3f,
    @location(2) colorA: vec4f, @location(4) colorB: vec4f, @location(3) width: f32) -> Out {
  var corners = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
    vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  var out: Out;
  out.color = select(colorA, colorB, corners[k].x > 0.5);
  out.position = guideCorner(view.matrix * vec4f(a, 1.0), view.matrix * vec4f(b, 1.0), corners[k],
    width, view.viewport.xy, view.pixelRatio);
  return out;
}
// Reversed depth: the greater is nearer; the scene in front, beyond the slack, hides the guide.
@fragment fn fragmentMain(in: Out) -> @location(0) vec4f {
  if (in.position.z < guideDepthLimit(in.position.xy * (view.scene / view.viewport.xy), in.position.z)) { discard; }
  return in.color;
}
@vertex fn faceMain(@location(0) p: vec3f, @location(1) color: vec4f) -> Out {
  var out: Out;
  out.color = color;
  out.position = view.matrix * vec4f(p, 1.0);
  return out;
}
// The foreground: over the scene whatever its depth; the pass's own depth orders its guides.
@fragment fn foregroundMain(in: Out) -> @location(0) vec4f {
  return in.color;
}
`,
  [GUIDE_CORNER_WGSL, GUIDE_DEPTH_LIMIT_WGSL],
)
