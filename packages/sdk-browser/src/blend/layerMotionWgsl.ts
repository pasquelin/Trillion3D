import { KEEP_ALPHA } from '../materials/surface/materialBlending.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { oncePerDevice } from '../gpu/core/oncePerDevice.ts'
import { worldTableWgsl } from '../geometry/dag/worlds/worldTable.ts'
import { PLACEMENT_MOTION_AT_EYE_WGSL } from '../geometry/dag/shader/worldPoseWgsl.ts'
import { NO_PLACEMENT } from './items.ts'
import { LAYER_MOTION_FORMAT, NO_LAYER_MOTION } from './responsive.ts'

/** The group the layers' motion pass binds its view and the placements' poses in (`drawLayerMotion`):
 *  the one the colour pass binds the reflections in, which this pass reads none of. */
export const LAYER_MOTION_GROUP = 1
/** Its bindings, past every binding a blend program declares in that group: the view, a uniform both
 *  stages read, and the placements' poses now and as the last drawn frame drew them, two record
 *  tables the vertex stage alone reads (`../geometry/dag/previousPoses.ts`) — no storage buffer
 *  beside the eight each stage of the blends' group 0 holds, the most a device must grant. */
export const LAYER_MOTION_BINDINGS = { view: 90, worlds: 91, previous: 92 } as const
/** Bytes of its view: the view-projections of this image and the last without jitter, both anchored
 *  at the eye; the render grid; the eye in single precision, then in doubles. */
export const LAYER_MOTION_VIEW_BYTES = 192
/** Bytes a pixel of the target takes: two half floats. */
export const LAYER_MOTION_BYTES = 4
/** The vertex stage the pass's pipelines draw with (`vertexWgsl.ts`): the blends' own, which hands
 *  down where each point stood in the last image (`layerBefore`). */
export const LAYER_MOTION_VERTEX = 'vsMoved'

/** The target as the layers' motion pass writes it: the motion of a layer that covers the pixel
 *  (alpha 1) replaces the one behind it, the layers drawn far to near; one that does not (alpha 0)
 *  leaves it. */
export const LAYER_MOTION_TARGET: GPUColorTargetState = {
  format: LAYER_MOTION_FORMAT,
  blend: {
    color: { operation: 'add', srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
    alpha: KEEP_ALPHA,
  },
}

/**
 * THE MOTION A LAYER DREW, in the layers' motion pass (`drawLayerMotion`), from the one record of the
 * poses the last drawn frame drew (`../geometry/dag/previousPoses.ts`) the velocity stage reads too:
 * - the vertex stage (`vsMoved`, `vertexWgsl.ts`) takes its point, anchored at the eye, to where it
 *   stood in the last image's world by its placement's motion (`placementMotionAtEye`, at the item's
 *   placement, `BlendItem.placement`), then to the last image's clip space by its view-projection
 *   without jitter (`layerBefore`), and hands that position down (`VSMoved.before`);
 * - the fragment (`fs<kind>Moved`) takes its own point to this image's clip space and gives the step
 *   between the two in render pixels, `y` down — the vector the temporal pass's `pixelVelocity`
 *   gives (`layerMotionOf`).
 * An item whose motion the poses cannot tell — deformed, moved by an offset, of no placement of the
 * cut — hands down no position (`w` 0): the pass writes `NO_LAYER_MOTION`, which the temporal pass reads
 * as a motion unknown (`followedVector`); so does a point the last image saw behind its eye. A
 * placement made since the last drawn frame took its pose at once: it stood.
 */
export const LAYER_MOTION_WGSL = wgslBlock(
  'LAYER_MOTION_WGSL',
  [
    worldTableWgsl('worlds', {
      group: LAYER_MOTION_GROUP,
      binding: LAYER_MOTION_BINDINGS.worlds,
      access: 'read',
    }),
    worldTableWgsl('previous', {
      group: LAYER_MOTION_GROUP,
      binding: LAYER_MOTION_BINDINGS.previous,
      access: 'read',
    }),
    PLACEMENT_MOTION_AT_EYE_WGSL,
  ],
  `
struct LayerMotionView{now:mat4x4f,before:mat4x4f,render:vec4f,eye:vec4f,exactEye:array<vec4u,2>}
@group(${LAYER_MOTION_GROUP}) @binding(${LAYER_MOTION_BINDINGS.view}) var<uniform> layerMotionView:LayerMotionView;
fn layerBefore(placement:u32,view:vec3f)->vec4f{
 if(placement==${NO_PLACEMENT}u){return vec4f(0.0);}
 let step=placementMotionAtEye(placement,layerMotionView.exactEye[0],layerMotionView.exactEye[1]);
 return layerMotionView.before*(step*vec4f(view-layerMotionView.eye.xyz,1.0));
}
fn layerMotionOf(view:vec3f,before:vec4f)->vec2f{
 if(before.w<=0.0){return vec2f(${NO_LAYER_MOTION}.0);}
 let now=layerMotionView.now*vec4f(view-layerMotionView.eye.xyz,1.0);
 return (now.xy/now.w-before.xy/before.w)*vec2f(0.5,-0.5)*layerMotionView.render.xy;
}`,
)

/** A record table the vertex stage reads by load (`worldTableWgsl`). */
const POSES_ENTRY = { texture: { sampleType: 'uint', viewDimension: '2d-array' } } as const

/** The layout of the group the layers' motion pass binds (`LAYER_MOTION_GROUP`): its view, which both
 *  stages read, and the placements' poses now and before, which the vertex stage alone reads. */
export const layerMotionLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D layers motion',
    entries: [
      {
        binding: LAYER_MOTION_BINDINGS.view,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform', minBindingSize: LAYER_MOTION_VIEW_BYTES },
      },
      { binding: LAYER_MOTION_BINDINGS.worlds, visibility: GPUShaderStage.VERTEX, ...POSES_ENTRY },
      {
        binding: LAYER_MOTION_BINDINGS.previous,
        visibility: GPUShaderStage.VERTEX,
        ...POSES_ENTRY,
      },
    ],
  }),
)
