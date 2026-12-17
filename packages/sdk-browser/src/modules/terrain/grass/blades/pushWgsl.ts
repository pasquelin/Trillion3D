import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { computeTextureEntry, computeUniformEntry } from '../../../../gpu/core/computeBindings.ts'
import { fieldLayout, vec4Array } from '../../../../gpu/core/fieldLayout.ts'
import { madeOnce } from '../../../../gpu/core/madeOnce.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { GRASS_TRAMPLE_MOST_SECONDS } from '../varietyDefaults.ts'

/**
 * THE GRASS'S PUSH FIELD AS A SHADER READS AND WRITES IT (`pushers.ts` drives it): one field a
 * view, `PUSH_FIELD_SIDE`² texels of `PUSH_FIELD_TEXEL` metres (32 m a side) about the eye, each the
 * way the blades rooted there are pushed over along the ground — x and z — and how freshly they
 * were trodden, its length: 1 the instant a foot crushed them, sinking to 0 (upright, the wake
 * gone) at `1 / PUSH_LIFE_SECONDS` a second —, in `rg16float`. Cell `c` — the ground from
 * `c · PUSH_FIELD_TEXEL` to `(c + 1) · PUSH_FIELD_TEXEL` along x and z — lies at texel
 * `c mod PUSH_FIELD_SIDE` (toric addressing) while it lies within the window, the
 * `PUSH_FIELD_SIDE`² cells from the window's least (its origin, snapped to the cell about the
 * eye): a step of the eye moves the origin, never a texel. Two textures take turns: each frame
 * that changes the field writes one from the other (`pushUpdate`), and the blades read both — the
 * field now (`pushAt`), and as the frame before drew it (`pushPrevAt`), what the image's motion is
 * made of.
 *
 * A frame's pass, a full-screen triangle over the field (no core storage format holds two half
 * floats): each texel reads the one before where its cell lay in the window before, shortens it by
 * `fall = seconds / PUSH_LIFE_SECONDS` — the world's clock, so ten frames of a tenth of a second
 * relax it as one of a second does, and a paused world relaxes nothing —, then takes each
 * pusher's capsule, the way its sphere swept along the ground over those seconds (its centre back
 * to its centre now, `pushDeposit`): over it, the blades bend along its motion and away from its
 * path, freshly trodden by `1 − (d / r)⁴` at the distance `d` from it — the whole sole crushes,
 * its rim brushes —, kept where that is fresher than the field holds: a step again on a wake
 * crushes it anew. The length is thus a clock: `(1 − |push|) · PUSH_LIFE_SECONDS` the seconds
 * since the blades were crushed (`pushBend` reads it so), the rim's older from the start. Below
 * `PUSH_FLOOR` a texel is upright: a field relaxed is all zero, and costs no pass — at most
 * `PUSH_LIFE_SECONDS` after its last step.
 */

/** Texels a side of the field. */
export const PUSH_FIELD_SIDE = 128
/** Metres a side of a texel: 32 m over the field. */
export const PUSH_FIELD_TEXEL = 0.25
/** The field's format: the push along x and z. */
export const PUSH_FIELD_FORMAT: GPUTextureFormat = 'rg16float'
/** Pushers a view's field takes a frame, at most: the page's first (`addPusher`), then the
 *  possessed character, then the nearest bodies' as the physics lists them (`bodiesNear`). */
export const MAX_PUSHERS = 64
/** Seconds of the world's clock a push takes to sink from crushed (1) to none in the field: the
 *  longest wake (`GRASS_TRAMPLE_MOST_SECONDS`). A blade reads how it stands from it (`pushBend`). */
export const PUSH_LIFE_SECONDS = GRASS_TRAMPLE_MOST_SECONDS
/** The least a frame's pass sinks the field by (`stepPushField` gathers the seconds till then): four
 *  steps of a half float's precision near 1, so the rounding of each texel's sinking strays by an
 *  eighth of it at most where the device rounds to the nearest, a quarter where it truncates. */
export const PUSH_FALL_STEP = 1 / 512
/** Below this length a texel's push is none. */
export const PUSH_FLOOR = 1 / 1024
/** Texels from the window's edge over which a push read fades out, so a push leaves no edge as
 *  the eye moves away from it.
 *  @internal */
export const PUSH_FADE_TEXELS = 8
/** How much more a moving pusher bends the blades along its motion than away from its path, at
 *  `PUSH_FULL_SPEED` and past it.
 *  @internal */
export const PUSH_FORWARD = 2
/** @internal Metres per second at which a pusher bends the blades fully along its motion. */
export const PUSH_FULL_SPEED = 1.5
/** Squared lengths under which a direction is none. */
const TINY = 1e-12

/** The field's block, as the blades read it: the window's origin now (`origins.xy`) and the frame
 *  before (`origins.zw`), the least cell along x and z; whether each holds a push (`live.x` now,
 *  `live.y` before; `pushAt` reads no texel of a field all upright); the boxes past which each
 *  bends no blade (`bent` now, `bentThen` before: `[x0, z0, x1, z1]`, world metres, empty
 *  `x0 > x1`; `pushAt` reads no texel past them) — the bent box (`PushField.bent`) grown by a texel,
 *  as a read between texels takes the four about it, rounded outward; the whole window, the
 *  frame's and the one before, while a wake grown may bend again what was let go (`PushField.wide`). */
export const PUSH_FIELD_VIEW = fieldLayout('PushFieldView', [
  ['origins', 'vec4i'],
  ['live', 'vec4u'],
  ['bent', 'vec4f'],
  ['bentThen', 'vec4f'],
] as const)

/** The pass's block: the origins (`origins.xy` the window written, `origins.zw` the window read),
 *  the length a push sinks by, `fall`, the world's `seconds` since the frame before, the `count` of pushers,
 *  whether the field read holds a push (`carry`), then two `vec4f` a pusher: its centre along x
 *  and z from the written window's origin, in metres, and its radius; its velocity along x and z,
 *  m/s. */
export const PUSH_UPDATE = fieldLayout('PushUpdate', [
  ['origins', 'vec4i'],
  ['fall', 'f32'],
  ['seconds', 'f32'],
  ['count', 'u32'],
  ['carry', 'u32'],
  ['pushers', vec4Array(2 * MAX_PUSHERS)],
] as const)

/** Where the pass binds what it reads, in group 0. */
export const PUSH_UPDATE_BINDING = { update: 0, before: 1 } as const
/** The pass's entry points. */
const PUSH_UPDATE_ENTRY = { vertex: 'fullscreen', fragment: 'pushUpdateMain' } as const

const CONSTS = wgslBlock(
  'PUSH_FIELD_CONSTS',
  [],
  `const PUSH_FIELD_SIDE=${PUSH_FIELD_SIDE};
const PUSH_FIELD_TEXEL=${PUSH_FIELD_TEXEL};
const PUSH_FLOOR=${PUSH_FLOOR};
const PUSH_FADE_TEXELS=${PUSH_FADE_TEXELS}.0;
const PUSH_FORWARD=${PUSH_FORWARD}.0;
const PUSH_FULL_SPEED=${PUSH_FULL_SPEED};
const PUSH_LIFE_SECONDS=${PUSH_LIFE_SECONDS}.0;`,
)

/**
 * The push `v` a texel holds, taken by a pusher's capsule where it bends the blades at `q` more:
 * `pusher` its centre now along x and z and its radius, `velocity` its own; its path the segment
 * from where it stood `seconds` before. Along its motion (by `PUSH_FORWARD` at full speed) and
 * away from its path, of length `1 − (d / r)⁴` at the distance `d` from the path; kept where it is
 * longer — fresher — than `v`.
 *  @internal */
export const pushDepositWgsl = wgslFn(
  'pushDeposit',
  [CONSTS],
  `fn pushDeposit(v:vec2f,q:vec2f,pusher:vec4f,velocity:vec2f,seconds:f32)->vec2f{
 let r=pusher.z;
 let tail=pusher.xy-velocity*seconds;
 let path=pusher.xy-tail;
 let along=dot(path,path);
 let t=select(0.0,clamp(dot(q-tail,path)/along,0.0,1.0),along>${TINY});
 let off=q-(tail+path*t);
 let d2=dot(off,off);
 if(d2>=r*r){return v;}
 let speed=length(velocity);
 let away=select(vec2f(0.0),off*inverseSqrt(d2),d2>${TINY});
 let forward=select(vec2f(0.0),velocity/speed,speed*speed>${TINY})*(PUSH_FORWARD*min(speed/PUSH_FULL_SPEED,1.0));
 let way=forward+away;
 let w2=dot(way,way);
 if(w2<=${TINY}){return v;}
 let e=d2/(r*r);
 let push=way*(inverseSqrt(w2)*(1.0-e*e));
 return select(v,push,dot(push,push)>dot(v,v));
}`,
)

/** The pass's program, made on the first ask: group 0 its block and the field before; each texel
 *  written as the header says. On the engine's list of texts (`engineShaders.fixture.ts`). */
export const pushUpdateWgsl = madeOnce(() =>
  wgslProgram(
    `${PUSH_UPDATE.wgsl}
@group(0) @binding(${PUSH_UPDATE_BINDING.update}) var<uniform> pushUpdate:PushUpdate;
@group(0) @binding(${PUSH_UPDATE_BINDING.before}) var pushBefore:texture_2d<f32>;
@fragment fn ${PUSH_UPDATE_ENTRY.fragment}(@builtin(position) position:vec4f)->@location(0) vec4f{
 let s=vec2i(position.xy);
 let o=pushUpdate.origins.xy;
 let before=pushUpdate.origins.zw;
 let c=o+((s-o)&vec2i(PUSH_FIELD_SIDE-1));
 var v=vec2f(0.0);
 if(pushUpdate.carry!=0u&&all(c>=before)&&all(c<before+PUSH_FIELD_SIDE)){
  v=textureLoad(pushBefore,s,0).xy;
  let l=length(v);
  v=select(vec2f(0.0),v*(max(l-pushUpdate.fall,0.0)/l),l>0.0);
 }
 let q=(vec2f(c-o)+0.5)*PUSH_FIELD_TEXEL;
 for(var k=0u;k<pushUpdate.count;k++){
  v=pushDeposit(v,q,pushUpdate.pushers[2u*k],pushUpdate.pushers[2u*k+1u].xy,pushUpdate.seconds);
 }
 if(dot(v,v)<PUSH_FLOOR*PUSH_FLOOR){v=vec2f(0.0);}
 return vec4f(v,0.0,0.0);
}`,
    [FULLSCREEN_VERTEX, CONSTS, pushDepositWgsl],
  ),
)

/** What the pass is beside its program (`pushUpdateWgsl`; `pushers.ts` draws it): its entries,
 *  seen by the fragment stage, and its target's format. */
export function describePushUpdate() {
  const stage = GPUShaderStage.FRAGMENT
  return {
    vertexEntry: PUSH_UPDATE_ENTRY.vertex,
    fragmentEntry: PUSH_UPDATE_ENTRY.fragment,
    entries: [
      computeUniformEntry(
        PUSH_UPDATE_BINDING.update,
        { minBindingSize: PUSH_UPDATE.words * 4 },
        stage,
      ),
      computeTextureEntry(PUSH_UPDATE_BINDING.before, 'unfilterable-float', '2d', stage),
    ],
    target: PUSH_FIELD_FORMAT,
  }
}

/** The bindings the blades read the field through, bindings 0 to 2 of group `group` — the block
 *  `pushView`, the field now `pushNow` and before `pushThen` —, which `pushAtWgsl` and
 *  `pushPrevAtWgsl` read; one block a group, made once. Their group is the field's own
 *  (`pushReadGroup`). */
const bindingBlocks = new Map<number, ReturnType<typeof wgslBlock>>()
export function pushFieldBindings(group: number) {
  let block = bindingBlocks.get(group)
  if (!block)
    bindingBlocks.set(
      group,
      (block = wgslBlock(
        'PUSH_FIELD_BINDINGS',
        [],
        `${PUSH_FIELD_VIEW.wgsl}
@group(${group}) @binding(0) var<uniform> pushView:PushFieldView;
@group(${group}) @binding(1) var pushNow:texture_2d<f32>;
@group(${group}) @binding(2) var pushThen:texture_2d<f32>;`,
      )),
    )
  return block
}

/** The layout entries of `pushFieldBindings`, seen by the blades' vertex stage, by their
 *  shadows' compute stage (`shadowPass.ts`) and by the fragment stage that lays the fine grass the
 *  field bends (`layPass.ts`), so all bind the field's one group. */
export function pushFieldLayoutEntries() {
  const stage = GPUShaderStage.VERTEX | GPUShaderStage.COMPUTE | GPUShaderStage.FRAGMENT
  return [
    computeUniformEntry(0, { minBindingSize: PUSH_FIELD_VIEW.words * 4 }, stage),
    computeTextureEntry(1, 'unfilterable-float', '2d', stage),
    computeTextureEntry(2, 'unfilterable-float', '2d', stage),
  ]
}

/**
 * The push of `field`, whose window's origin is `o`, at `p` (world metres along x and z): bilinear
 * between the four texels about it, faded out over the `PUSH_FADE_TEXELS` nearest the window's
 * edge, none past it. Four loads, no sampler.
 */
const pushTexelsWgsl = wgslFn(
  'pushTexels',
  [CONSTS],
  `fn pushTexels(field:texture_2d<f32>,o:vec2i,p:vec2f)->vec2f{
 let g=p*(1.0/PUSH_FIELD_TEXEL)-vec2f(o)-0.5;
 let last=f32(PUSH_FIELD_SIDE-1);
 let edge=min(min(g.x,g.y),min(last-g.x,last-g.y));
 if(!(edge>0.0)){return vec2f(0.0);}
 let i=vec2i(floor(g));
 let f=g-vec2f(i);
 let c=o+i;
 let m=vec2i(PUSH_FIELD_SIDE-1);
 let v00=textureLoad(field,c&m,0).xy;
 let v10=textureLoad(field,(c+vec2i(1,0))&m,0).xy;
 let v01=textureLoad(field,(c+vec2i(0,1))&m,0).xy;
 let v11=textureLoad(field,(c+vec2i(1,1))&m,0).xy;
 return mix(mix(v00,v10,f.x),mix(v01,v11,f.x),f.y)*min(edge/PUSH_FADE_TEXELS,1.0);
}`,
)

/** Whether `p` (world metres along x and z) lies in the box `box` (`PushFieldView.bent`): past it,
 *  the field bends no blade, and is not read. */
const pushBentWgsl = wgslFn(
  'pushBent',
  [],
  `fn pushBent(p:vec2f,box:vec4f)->bool{return all(p>=box.xy)&&all(p<=box.zw);}`,
)

/** The push at `p` (world metres along x and z) now: the way the blades rooted there are pushed
 *  over, of length 0 (upright) to 1 (laid down); none past the box it bends (`bent`), where what
 *  it holds bends no blade. Its host lists `pushFieldBindings`. */
export const pushAtWgsl = wgslFn(
  'pushAt',
  [pushTexelsWgsl, pushBentWgsl],
  `fn pushAt(p:vec2f)->vec2f{
 if(pushView.live.x==0u||!pushBent(p,pushView.bent)){return vec2f(0.0);}
 return pushTexels(pushNow,pushView.origins.xy,p);
}`,
)

/** The push at `p` as the frame before drew it (`pushAt`, its box `bentThen`): what a blade's
 *  motion is made of. Its host lists `pushFieldBindings`. */
export const pushPrevAtWgsl = wgslFn(
  'pushPrevAt',
  [pushTexelsWgsl, pushBentWgsl],
  `fn pushPrevAt(p:vec2f)->vec2f{
 if(pushView.live.y==0u||!pushBent(p,pushView.bentThen)){return vec2f(0.0);}
 return pushTexels(pushThen,pushView.origins.zw,p);
}`,
)

/**
 * A blade's bend under the push `push` (`pushAt`), in quarter turns along the ground, its variety's
 * wake `trample` (`bladeTrample`): `x` the seconds it stays laid, `y` the seconds by which it stands
 * again, `z` how far it lies. The push's length tells the seconds since it was crushed,
 * `a = (1 − |push|) · PUSH_LIFE_SECONDS`; the blade lies at `z` along the push while `a ≤ x`, then
 * stands back up as `z · (1 − smoothstep(x, y, a))` — a soft lift, still at its two ends —, upright
 * from `y` on. A foot's rim, trodden older, lifts first: the wake narrows as it fades.
 */
export const pushBendWgsl = wgslFn(
  'pushBend',
  [CONSTS],
  `fn pushBend(push:vec2f,trample:vec4f)->vec2f{
 let l=length(push);
 if(!(l>0.0)){return vec2f(0.0);}
 let age=(1.0-min(l,1.0))*PUSH_LIFE_SECONDS;
 return push*(trample.z*(1.0-smoothstep(trample.x,trample.y,age))/l);
}`,
)
