import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { DISPLAY_ROUTE_WGSL, displayMaskWgsl } from '../../blend/display/displayFilter.ts'
import { WORKGROUP_THREADS } from '../../gpu/dispatch/grid.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { drawStruct } from '../drawWords.ts'
import {
  perspectiveDivide,
  pixelToNdc,
  transformHomogeneousPoint,
} from '../../../../math/src/wgsl/projection.ts'
import { unitToSigned2 } from '../../../../math/src/wgsl/reals.ts'
import { DIVISOR_FLOOR } from '../../../../math/src/wgsl/constants.ts'
import { preExposedWgsl } from '../../post/exposure/preWgsl.ts'
import {
  clipDirective,
  clippedStructText,
  clipReturn,
  clipReturnType,
  cutByPixel,
  type Clipping,
} from '../../gpu/core/clipDistances.ts'
import { planeDistance } from '../../../../math/src/wgsl/geometry.ts'
import { CURVE_WGSL, curveBinding } from './curveTable.ts'
import type { DrawModules } from './moduleSet.ts'
import {
  flipbookWgsl,
  frameOut,
  frameText,
  PICTURE_BINDINGS_TEXT,
  texelText,
} from './flipbookWgsl.ts'
import { SORTED_BINDING_TEXT } from './depthSortWgsl.ts'
import { ribbonVertexText } from './ribbonWgsl.ts'
import { MESH_CORNERS_BINDING_TEXT, meshDecls, meshVertexText } from './meshDrawWgsl.ts'

// The particle state the step writes (`stepWgsl.ts`) and the draw reads (`webgpuParticleDraw.ts`), and
// the draw's program.

/** Vertices of a disc: two triangles as one strip (`DISC_TOPOLOGY`). */
export const DISC_VERTICES = 4
/** The disc's topology: corner `v` at `(v & 1, v >> 1)` scaled to ±1, the strip's two triangles
 *  the square's halves. */
export const DISC_TOPOLOGY: GPUPrimitiveTopology = 'triangle-strip'

/** Bytes of a pool's state before its particles: the draw's indirect arguments — a disc's
 *  vertices, the instances the step's window holds — then the window's first slot and three pad
 *  words. */
export const PARTICLE_STATE_HEAD = 32

/** Bytes of a step workgroup's partial window: its lowest live slot as a complement, one past its
 *  highest, 0 and 0 without one. */
export const PARTICLE_PARTIAL_BYTES = 8

/** A pool's state as the step writes it: the window (`PARTICLE_STATE_HEAD`), then the slots. */
export const STATE_WGSL = wgslBlock(
  'STATE_WGSL',
  [],
  `
struct Particle { position: vec4f, velocity: vec4f, shape: vec4f, color: vec4f }
struct Window { vertices: u32, instances: u32, firstVertex: u32, firstInstance: u32, first: u32, pad0: u32, pad1: u32, pad2: u32 }
struct State { window: Window, particles: array<Particle> }`,
)

/** Bytes of a pool's window dispatch: its workgroups along x, its rows of them along y past one
 *  dimension's (`groupGrid`), then 1, written by `bound`. */
export const PARTICLE_ARGS_BYTES = 12

/** The workgroups covering `slots` slots. */
export const particleGroups = (slots: number) => ceilDiv(slots, WORKGROUP_THREADS)

/** The draw's text of each module (`DrawModules`): the size's factor, the turn and the colour at the
 *  particle's share of its life `life`. */
const lookText = (m: DrawModules) => `
  let grow = ${m.sizeCurve ? 'curveAt(life, 1u).x' : '1.0'};
  let angle = ${m.spin === 'curve' ? 'p.shape.z + p.shape.w * p.velocity.w * curveAt(life, 1u).y' : m.spin === 'rate' ? 'p.shape.z + p.shape.w * p.position.w' : 'p.shape.z'};
  o.color = p.color * ${m.colorCurve ? 'curveAt(life, 0u)' : 'mix(vec4f(1), draw.ending, life)'};`

/** The sprite's axes in the pool's frame and its half size `side` at its corner: across the view
 *  (`draw.right`, `draw.up`), or along the velocity as the view sees it — its length lengthened
 *  by half the way it goes across the view in `draw.stretch` seconds —, the view's up where it
 *  heads straight along the view. */
const facingText = (m: DrawModules) =>
  m.align
    ? `
  let seen = vec2f(dot(p.velocity.xyz, draw.right), dot(p.velocity.xyz, draw.up));
  let pace = length(seen);
  let along = select(vec2f(0, 1), seen / pace, pace > DIVISOR_FLOOR);
  let axisUp = draw.right * along.x + draw.up * along.y;
  let axisRight = draw.right * along.y - draw.up * along.x;
  let side = o.corner * vec2f(p.shape.x * grow, p.shape.y * grow + 0.5 * pace * draw.stretch);`
    : `
  let axisUp = draw.up;
  let axisRight = draw.right;
  let side = o.corner * p.shape.xy * grow;`

/** The vertex stage's text of a sprite, `dead` what it returns for a corner drawn nowhere: a sorted
 *  pool's instances its list's slots, the farthest first (`depthSortWgsl.ts`), each a disc across the
 *  view — or along its velocity —, turned by its rotation. */
const spriteText = (m: DrawModules, dead: string) => `
  let slot = ${m.sorted ? 'sorted.slots[i]' : 'state.window.first + i'};
  let p = state.particles[slot];
  var o: Out;
  o.at = vec4f(2, 2, 2, 1);
  if (!(p.position.w < p.velocity.w)) { return ${dead}; }
  o.corner = unitToSigned2(vec2f(f32(v & 1u), f32(v >> 1u)));
  let life = p.position.w / p.velocity.w;${lookText(m)}${facingText(m)}${frameText(m)}
  let turn = vec2f(cos(angle), sin(angle));
  o.local = p.position.xyz + axisRight * (side.x * turn.x + side.y * turn.y) + axisUp * (side.y * turn.x - side.x * turn.y);
  o.at = draw.clip * vec4f(o.local, 1);`

/** The binding of the curves' table in the draw's group. */
const DRAW_CURVES_BINDING = 3

/** The fragment stage of the modules `m`: the texel it covers with (`texelText`) — its colour
 *  multiplying the particle's, its opacity the coverage's —, soft where it nears the scene's depth
 *  along the view; `fs` the lit colour, `fsHoldout` the alpha holdout's accumulation, `fsRouted`
 *  through the display layers. */
const fragmentText = (
  m: DrawModules,
  clipping?: Clipping,
) => `fn coverage(in: Out, opacity: f32) -> f32 {
  let ndc = pixelToNdc(in.at.xy, draw.drawn);
  let scene = transformHomogeneousPoint(draw.unclip, vec3f(ndc, textureLoad(depth, vec2i(in.at.xy), 0)));
  let behind = dot(perspectiveDivide(scene) - in.local, draw.forward);
  let soft = select(1.0, saturate(behind / draw.softness), abs(scene.w) > DIVISOR_FLOOR);
  return opacity * soft * in.color.a;
}
fn texel(in: Out) -> vec4f { return ${texelText(m)}; }
fn shade(in: Out) -> vec4f {
  let t = texel(in);
  return vec4f(preExposedClipped(${m.flipbook === 'none' ? 'in.color.rgb' : 'in.color.rgb * t.rgb'}), coverage(in, t.a));
}
${clipping === 'pixel' ? 'fn particleClipped(in: Out) -> bool { return planeDistance(draw.clipPlane, in.local) < 0.0; }\n' : ''}@fragment fn fs(in: Out) -> @location(0) vec4f { let s = shade(in); return vec4f(s.rgb, 1) * s.a; }
// The alpha holdout's accumulation of a premultiplied pool (\`../../blend/holdout.ts\`), drawn where the alpha holdout is not in effect: it lets \`1 − coverage\` of the path through.
@fragment fn fsHoldout(in: Out) -> @location(0) vec4f { return vec4f(0.0, 0.0, 0.0, 1.0 - coverage(in, texel(in).a)); }
struct Routed { @location(0) color: vec4f, @location(1) tint: vec4f, @location(2) add: vec4f }
@fragment fn fsRouted(in: Out) -> Routed {
  let s = shade(in);
  let c = vec4f(s.rgb, 1) * s.a;
  let r = displayRoute(s.rgb, draw.exposure, u32(draw.curve), draw.unlit != 0, c.a, maskAt(in.at), draw.bake);
  return Routed(c * r.keep, r.tint, r.add);
}`

/** Per slot of the step's window, a disc across the view, its size, turn and colour changing with
 *  age as its modules `m` say, soft at its
 *  edge and where it nears the scene's depth along the view; one module, two fragment entries.
 *  `fs` writes the lit colour. `fsRouted`, an image with display layers
 *  (`../../blend/display/displayFilter.ts`): where the mask is set, the disc maps the tint and the added
 *  value by its display colour, not the lit image. */
const particleDrawWgsl = (m: DrawModules, clipping?: Clipping) => {
  const curves = m.colorCurve || m.sizeCurve || m.spin === 'curve'
  return wgslProgram(
    /* wgsl */ `@group(0) @binding(0) var<uniform> draw: Draw;
@group(0) @binding(1) var<storage, read> state: State;
@group(0) @binding(2) var depth: texture_depth_2d;
${curves ? curveBinding(DRAW_CURVES_BINDING) : ''}
${m.flipbook === 'none' ? '' : PICTURE_BINDINGS_TEXT}
${m.sorted ? SORTED_BINDING_TEXT : ''}
${m.mesh === 'none' ? '' : MESH_CORNERS_BINDING_TEXT}
struct Out { ${outOf(m).join(', ')} }${clipping === 'distance' ? `\n${clippedStructText('Out', outOf(m))}` : ''}
@vertex fn vs(@builtin(vertex_index) v: u32, @builtin(instance_index) i: u32) -> ${clipReturnType('Out', clipping)} {${
      m.ribbon !== 'none'
        ? ribbonVertexText(m, clipReturn('Out', clipping, 'o', '1.0'), lookText(m))
        : m.mesh !== 'none'
          ? meshVertexText(m, clipReturn('Out', clipping, 'o', '1.0'), lookText(m))
          : spriteText(m, clipReturn('Out', clipping, 'o', '1.0'))
    }
  return ${clipReturn('Out', clipping, 'o', 'planeDistance(draw.clipPlane, o.local)')};
}
${fragmentText(m, clipping)}`,
    [
      drawStruct(!!clipping),
      STATE_WGSL,
      preExposedWgsl('draw.preExposure'),
      DISPLAY_ROUTE_WGSL,
      displayMaskWgsl(1),
      perspectiveDivide,
      transformHomogeneousPoint,
      DIVISOR_FLOOR,
      pixelToNdc,
      unitToSigned2,
      ...clipDirective(clipping),
      ...(clipping ? [planeDistance] : []),
      ...(curves ? [CURVE_WGSL] : []),
      ...(m.flipbook === 'none' ? [] : [flipbookWgsl(m.flipbook)]),
      ...meshDecls(m),
    ],
  )
}

/** The members of the draw's vertex output of the modules `m`, as the struct both stages share
 *  (`Out`): a flipbook's frames after the disc's own. */
const outOf = (m: DrawModules) => [
  '@builtin(position) at: vec4f',
  '@location(0) corner: vec2f',
  '@location(1) local: vec3f',
  '@location(2) color: vec4f',
  ...frameOut(m),
]

/** The draw's module of the modules `m`, made to cut at the view's plane (`Clipping`): by the vertex
 *  stage's clip distance, or, each fragment entry leaving a pixel behind the plane
 *  (`particleClipped`); nothing of the cut in the text without `clipping`. */
export const particleDrawShader = (m: DrawModules, clipping?: Clipping) =>
  clipping
    ? cutByPixel(
        particleDrawWgsl(m, clipping),
        'Out',
        'if (particleClipped(in)) { discard; }',
        clipping,
      )
    : particleDrawWgsl(m)
