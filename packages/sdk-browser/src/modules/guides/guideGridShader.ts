import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { GUIDE_DEPTH_LIMIT_WGSL } from './guideShaders.ts'

/**
 * The ground grid's program (`Guides.grid`): one triangle over the screen, each pixel worked out
 * from the map of the screen onto the plane (`writeGridView`, `./guideGridView.ts`), no line
 * geometry. A pixel's point `(x, z)` on the plane and how far it moves from one pixel to the next,
 * across each way of lines, are exact derivatives of that map — no neighbour read —, and so is its
 * distance in pixels to a line, straight on the screen (`pixelsTo`); a line is a
 * band of its width in image pixels seen through a tent two pixels wide (`cover`), so that the
 * shares of the pixels across a line add up to its width wherever it falls between them. Each way
 * of lines (`wayInk`) shows the finest size whose lines stand `gone` pixels apart or more, faded in
 * from `gone` to `whole` by a smooth step, and the size above, its lines major as much as the size
 * under them shows; its spacing read no closer than `1 / fadeWays` times the other way's. The axes
 * are laid over, then the whole faded by the haze, read on `W` (one over the distance ahead). The
 * colour is premultiplied light, laid over the display seen as light: a line's share of a pixel is
 * a share of its light, whatever its phase under the pixels. In the scene, a pixel whose plane point lies behind
 * the scene's surface is left (`guideDepthLimit`); in the foreground, nothing hides it.
 */
export const GRID_WGSL = wgslProgram(
  `
struct View { viewport: vec4f, scene: vec2f, foot: vec2f, toPlane: mat3x3f, depthRow: vec4f,
  phases: array<vec4f, 4>, widths: vec4f, pales: vec4f, fade: vec4f, haze: vec4f,
  color: vec4f, majorColor: vec4f, axisX: vec4f, axisZ: vec4f };
@group(0) @binding(0) var<uniform> view: View;
// The share of the tent two pixels wide, centred on naught, left of \`x\`.
fn tentBelow(x: f32) -> f32 {
  let t = clamp(x, -1.0, 1.0);
  return select(1.0 - 0.5 * (1.0 - t) * (1.0 - t), 0.5 * (1.0 + t) * (1.0 + t), t < 0.0);
}
// The share of a pixel \`off\` pixels from the middle of a line \`width\` pixels wide.
fn cover(off: f32, width: f32) -> f32 {
  return tentBelow(off + 0.5 * width) - tentBelow(off - 0.5 * width);
}
// The phase of the lines of size \`level\` across the way \`way\` at the foot.
fn phaseOf(level: u32, way: u32) -> f32 {
  let pair = view.phases[level >> 1u];
  let both = select(pair.xy, pair.zw, (level & 1u) == 1u);
  return both[way];
}
// How many pixels the pixel of nearness \`near\` (\`W\`) lies from the line \`line\` metres from the
// foot along a way, \`at\` the pixel's own place, \`slope\` the change of that way's \`X\` across and
// down: exact, a line of the plane being straight on the screen (\`X - line W = 0\`).
fn pixelsTo(at: f32, line: f32, slope: vec2f, near: f32) -> f32 {
  let w = vec2f(view.toPlane[0].z, view.toPlane[1].z);
  return abs(at - line) * near / length(slope - line * w);
}
// Whether the line \`along\` metres from the pixel along a way lies past the reach of a line
// \`width\` pixels wide, its tent's half added (\`cover\` naught there), read no nearer than it can
// be, a thousandth spared for rounding: the metres a pixel spans across the line are at most those
// at the pixel, \`read\` or less, and the change of the way's \`W\` over those \`along\` metres
// (\`pixelsTo\`), with no root.
fn lineBeyond(along: f32, read: f32, near: f32, width: f32) -> bool {
  let w = vec2f(view.toPlane[0].z, view.toPlane[1].z);
  let span = read + abs(along) * (abs(w.x) + abs(w.y)) / near;
  return abs(along) >= (0.5 * width + 1.0) * span * 1.001;
}
// The ink of the lines of one way at \`at\` metres from the foot along it, the pixel of nearness
// \`near\` and the change \`slope\` (\`pixelsTo\`), their spacing read as \`read\` metres a pixel,
// a size whole from \`whole\` pixels apart: premultiplied.
fn wayInk(at: f32, slope: vec2f, near: f32, read: f32, way: u32, whole: f32) -> vec4f {
  let gone = view.fade.x;
  let levels = u32(view.fade.w);
  let first = u32(max(0.0, ceil(log2(gone * read / view.haze.z) / log2(10.0))));
  var size = view.haze.z * pow(10.0, f32(first));
  var under = 0.0;
  var best = vec4f(0.0);
  for (var level = first; level < min(first + 2u, levels); level++) {
    let shows = smoothstep(gone, whole, size / read);
    let along = (fract(at / size + phaseOf(level, way) + 0.5) - 0.5) * size;
    let width = mix(view.widths.x, view.widths.y, under);
    if (level > first && lineBeyond(along, read, near, width)) { break; }
    let off = pixelsTo(at, at - along, slope, near);
    let alpha = cover(off, width) * mix(view.pales.x, view.pales.y, under) * shows;
    if (alpha > best.a) {
      best = vec4f(mix(view.color.rgb, view.majorColor.rgb, under) * alpha, alpha);
    }
    under = shows;
    size *= 10.0;
  }
  return best;
}
// \`top\` over \`under\`, both premultiplied.
fn over(top: vec4f, under: vec4f) -> vec4f { return top + under * (1.0 - top.a); }
// The axis of \`ink\` at \`line\` metres from the foot along a way (\`pixelsTo\`).
fn axisInk(at: f32, line: f32, slope: vec2f, near: f32, ink: vec4f) -> vec4f {
  let alpha = cover(pixelsTo(at, line, slope, near), view.widths.z) * view.pales.z;
  return vec4f(ink.rgb * alpha, alpha);
}
// How much of the grid the haze leaves at the plane point \`q\`: none behind the eye.
fn hazeOf(q: vec3f) -> f32 {
  if (q.z <= 0.0) { return 0.0; }
  return smoothstep(view.haze.x, view.haze.y, q.z);
}
// Whether the plane point \`q\` lies behind the eye or past the haze: no ink there.
fn gridGone(q: vec3f) -> bool { return hazeOf(q) <= 0.0; }
// The grid's ink at the point \`q\` of the plane (\`G · (column, row, 1)\`): none where it lies
// behind the eye or past the haze, the lines' work skipped there.
fn gridOf(q: vec3f) -> vec4f {
  let haze = hazeOf(q);
  if (haze <= 0.0) { return vec4f(0.0); }
  let inv = 1.0 / q.z;
  let x = q.x * inv;
  let z = q.y * inv;
  let across = view.toPlane[0];
  let down = view.toPlane[1];
  let slopeX = vec2f(across.x, down.x);
  let slopeZ = vec2f(across.y, down.y);
  let w = vec2f(across.z, down.z);
  // The metres a pixel spans across each way: what the sizes shown are read by.
  let footX = length(slopeX - x * w) * inv;
  let footZ = length(slopeZ - z * w) * inv;
  let least = max(footX, footZ) * view.fade.z;
  // Near the horizon a size's spacing shrinks fast from one row to the next, \`rows\` pixels below
  // it: its fade then starts earlier, so that it spans enough rows to change by little a row
  // (under a 32nd of a line, the haze's own change aside, at two pixels the CSS pixel). Read in
  // sizes of \`gone\`, so that the same view drawn finer fades alike; the same for both ways.
  let rows = q.z / length(w);
  let whole = max(view.fade.y, view.fade.x * exp(24.0 * view.fade.x / rows));
  var ink = wayInk(x, slopeX, q.z, max(footX, least), 0u, whole);
  ink = over(wayInk(z, slopeZ, q.z, max(footZ, least), 1u, whole), ink);
  ink = over(axisInk(z, -view.foot.y, slopeZ, q.z, view.axisX), ink);
  ink = over(axisInk(x, -view.foot.x, slopeX, q.z, view.axisZ), ink);
  return ink * haze;
}
// Whether the scene's surface stands in front of the plane point \`q\` under the pixel \`pixel\`.
fn hiddenAt(pixel: vec2f, q: vec3f) -> bool {
  let depth = dot(view.depthRow.xyz, q);
  return depth < guideDepthLimit(pixel * (view.scene / view.viewport.xy), depth);
}
// Whether the scene's grid works out the pixel \`pixel\` of plane point \`q\`: not past the haze nor
// behind the eye, tested first, before the scene's depth is read; not behind the scene's surface.
fn sceneKept(pixel: vec2f, q: vec3f) -> bool { return !(gridGone(q) || hiddenAt(pixel, q)); }
// The grid's ink at the pixel \`pixel\` (\`gridOf\`).
fn gridAt(pixel: vec2f) -> vec4f { return gridOf(view.toPlane * vec3f(pixel, 1.0)); }
// In the scene, a plane point behind the scene's surface is left before its lines are worked out;
// one past the haze before the scene's depth is read.
@fragment fn gridMain(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let q = view.toPlane * vec3f(pixel.xy, 1.0);
  if (!sceneKept(pixel.xy, q)) { discard; }
  let ink = gridOf(q);
  if (ink.a <= 0.0) { discard; }
  return ink;
}
@fragment fn gridForeground(@builtin(position) pixel: vec4f) -> @location(0) vec4f {
  let ink = gridAt(pixel.xy);
  if (ink.a <= 0.0) { discard; }
  return ink;
}
`,
  [FULLSCREEN_VERTEX, GUIDE_DEPTH_LIMIT_WGSL],
)
