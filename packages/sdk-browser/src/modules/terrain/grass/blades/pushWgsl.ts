import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock, wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { computeTextureEntry, computeUniformEntry } from '../../../../gpu/core/computeBindings.ts'
import { fieldLayout, vec4Array } from '../../../../gpu/core/fieldLayout.ts'
import { madeOnce } from '../../../../gpu/core/madeOnce.ts'
import { FULLSCREEN_VERTEX } from '../../../../gpu/shader/fullscreenTriangle.ts'

/**
 * THE GRASS'S PUSH FIELD AS A SHADER READS AND WRITES IT (`pushers.ts` drives it): one field a
 * view, `PUSH_FIELD_SIDE`² texels of `PUSH_FIELD_TEXEL` metres (32 m a side) about the eye, each the
 * way the blades rooted there are pushed over along the ground — x and z, its length from 0
 * (upright) to 1 (laid down) —, in `rg16float`. Cell `c` — the ground from `c · PUSH_FIELD_TEXEL`
 * to `(c + 1) · PUSH_FIELD_TEXEL` along x and z — lies at texel `c mod PUSH_FIELD_SIDE` (toric
 * addressing) while it lies within the window, the `PUSH_FIELD_SIDE`² cells from the window's least
 * (its origin, snapped to the cell about the eye): a step of the eye moves the origin, never a
 * texel. Two textures take turns: each frame that changes the field writes one from the other
 * (`pushUpdate`), and the blades read both — the field now (`pushAt`), and as the frame before
 * drew it (`pushPrevAt`), what the image's motion is made of.
 *
 * A frame's pass, a full-screen triangle over the field (no core storage format holds two half
 * floats): each texel reads the one before where its cell lay in the window before, relaxes it by
 * `decay = exp(−seconds / PUSH_RELAX_SECONDS)` — the world's clock, so ten frames of a tenth of a
 * second relax it as one of a second does, and a paused world relaxes nothing —, then takes each
 * pusher's capsule, the way its sphere swept along the ground over those seconds (its centre back
 * to its centre now, `pushDeposit`): over it, the blades bend along its motion and away from its
 * path, by `1 − (d / r)²` at the distance `d` from it, kept where that bends more than the field
 * holds. Below `PUSH_FLOOR` a texel is upright: a field relaxed is all zero, and costs no pass.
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
/** Seconds of the world's clock a push takes to relax by `e` in the field. A blade's own bend
 *  relaxes faster as it is stiffer (`pushBend`). */
export const PUSH_RELAX_SECONDS = 3
/** Below this length a texel's push is none. */
export const PUSH_FLOOR = 1 / 1024
/** Texels from the window's edge over which a push read fades out, so a push leaves no edge as
 *  the eye moves away from it. */
export const PUSH_FADE_TEXELS = 8
/** How much more a moving pusher bends the blades along its motion than away from its path, at
 *  `PUSH_FULL_SPEED` and past it. */
export const PUSH_FORWARD = 2
/** Metres per second at which a pusher bends the blades fully along its motion. */
export const PUSH_FULL_SPEED = 1.5
/** Squared lengths under which a direction is none. */
const TINY = 1e-12

/** The field's block, as the blades read it: the window's origin now (`origins.xy`) and the frame
 *  before (`origins.zw`), the least cell along x and z; whether each holds a push (`live.x` now,
 *  `live.y` before; `pushAt` reads no texel of a field all upright). */
export const PUSH_FIELD_VIEW = fieldLayout('PushFieldView', [
  ['origins', 'vec4i'],
  ['live', 'vec4u'],
] as const)

/** The pass's block: the origins (`origins.xy` the window written, `origins.zw` the window read),
 *  the relaxation `decay`, the world's `seconds` since the frame before, the `count` of pushers,
 *  whether the field read holds a push (`carry`), then two `vec4f` a pusher: its centre along x
 *  and z from the written window's origin, in metres, and its radius; its velocity along x and z,
 *  m/s. */
export const PUSH_UPDATE = fieldLayout('PushUpdate', [
  ['origins', 'vec4i'],
  ['decay', 'f32'],
  ['seconds', 'f32'],
  ['count', 'u32'],
  ['carry', 'u32'],
  ['pushers', vec4Array(2 * MAX_PUSHERS)],
] as const)

/** Where the pass binds what it reads, in group 0. */
export const PUSH_UPDATE_BINDING = { update: 0, before: 1 } as const
/** The pass's entry points. */
export const PUSH_UPDATE_ENTRY = { vertex: 'fullscreen', fragment: 'pushUpdateMain' } as const

const CONSTS = wgslBlock(
  'PUSH_FIELD_CONSTS',
  [],
  `const PUSH_FIELD_SIDE=${PUSH_FIELD_SIDE};
const PUSH_FIELD_TEXEL=${PUSH_FIELD_TEXEL};
const PUSH_FLOOR=${PUSH_FLOOR};
const PUSH_FADE_TEXELS=${PUSH_FADE_TEXELS}.0;
const PUSH_FORWARD=${PUSH_FORWARD}.0;
const PUSH_FULL_SPEED=${PUSH_FULL_SPEED};`,
)

/**
 * The push `v` a texel holds, taken by a pusher's capsule where it bends the blades at `q` more:
 * `pusher` its centre now along x and z and its radius, `velocity` its own; its path the segment
 * from where it stood `seconds` before. Along its motion (by `PUSH_FORWARD` at full speed) and
 * away from its path, of length `1 − (d / r)²` at the distance `d` from the path.
 */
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
 let push=way*(inverseSqrt(w2)*(1.0-d2/(r*r)));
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
  v=textureLoad(pushBefore,s,0).xy*pushUpdate.decay;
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

/** The layout entries of `pushFieldBindings`, seen by the blades' vertex stage and by their
 *  shadows' compute stage (`shadowPass.ts`), so both bind the field's one group. */
export function pushFieldLayoutEntries() {
  const stage = GPUShaderStage.VERTEX | GPUShaderStage.COMPUTE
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

/** The push at `p` (world metres along x and z) now: the way the blades rooted there are pushed
 *  over, of length 0 (upright) to 1 (laid down). Its host lists `pushFieldBindings`. */
export const pushAtWgsl = wgslFn(
  'pushAt',
  [pushTexelsWgsl],
  `fn pushAt(p:vec2f)->vec2f{
 if(pushView.live.x==0u){return vec2f(0.0);}
 return pushTexels(pushNow,pushView.origins.xy,p);
}`,
)

/** The push at `p` as the frame before drew it (`pushAt`): what a blade's motion is made of. Its
 *  host lists `pushFieldBindings`. */
export const pushPrevAtWgsl = wgslFn(
  'pushPrevAt',
  [pushTexelsWgsl],
  `fn pushPrevAt(p:vec2f)->vec2f{
 if(pushView.live.y==0u){return vec2f(0.0);}
 return pushTexels(pushThen,pushView.origins.zw,p);
}`,
)

/**
 * A blade's bend under the push `push` (`pushAt`), its `stiffness` 0 to 1: the push, its length
 * raised to the power `1 + 2 · stiffness`. The field relaxes by `exp(−t / PUSH_RELAX_SECONDS)`, so a
 * blade stands back up by `exp(−t · (1 + 2 · stiffness) / PUSH_RELAX_SECONDS)`: 3 s for the
 * softest, 1.5 s at the default 0.5, 1 s for the stiffest — and bends less under a light push.
 */
export const pushBendWgsl = wgslFn(
  'pushBend',
  [],
  `fn pushBend(push:vec2f,stiffness:f32)->vec2f{
 let l=length(push);
 return select(vec2f(0.0),push*exp2(2.0*stiffness*log2(max(l,1e-30))),l>0.0);
}`,
)
