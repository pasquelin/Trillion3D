import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { oncePerDevice } from '../gpu/core/oncePerDevice.ts'
import { LAYER_MOTION_FORMAT, NO_LAYER_MOTION } from './responsive.ts'

/** The group the layers' motion pass binds its view and the items' motion in (`drawLayerMotion`): the
 *  one the colour pass binds the reflections in, which this pass reads none of. */
export const LAYER_MOTION_GROUP = 1
/** Its bindings, past every binding a blend program declares in that group. */
export const LAYER_MOTION_BINDINGS = { view: 90, motions: 91 } as const
/** Bytes of its view: the view-projections of this image and the last without jitter, then the render
 *  grid. */
export const LAYER_MOTION_VIEW_BYTES = 144
/** Bytes an item's motion takes in its table: one matrix. */
export const LAYER_MOTION_ITEM_BYTES = 64
/** Bytes a pixel of the target takes: two half floats. */
export const LAYER_MOTION_BYTES = 4

/** The target as the layers' motion pass writes it: the motion of a layer that covers the pixel
 *  (alpha 1) replaces the one behind it, the layers drawn far to near; one that does not (alpha 0)
 *  leaves it. */
export const LAYER_MOTION_TARGET: GPUColorTargetState = {
  format: LAYER_MOTION_FORMAT,
  blend: {
    color: { operation: 'add', srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
    alpha: { operation: 'add', srcFactor: 'zero', dstFactor: 'one' },
  },
}

/**
 * THE MOTION A LAYER DREW, in the layers' motion pass (`drawLayerMotion`): the fragment's point in the
 * world (`world`, the stage's `view`) taken to where it stood in the last image's world by its item's
 * matrix (`layerMotions`, at the item's rank `item`, the stage's `ITEM_WORD`: the item's world then
 * times the inverse of its world now, `writeLayerMotions`), then to the last image's clip space by its
 * view-projection without jitter (`layerMotionView.before`), and to this image's by this one's
 * (`layerMotionView.now`), the step between them in render pixels, `y` down — the vector the temporal
 * pass's `pixelVelocity` gives. An item whose motion the pass cannot know — deformed, moved by an
 * offset, or not drawn in the last image — has a matrix of zeros, its point no `w`: the pass writes
 * `NO_LAYER_MOTION`, which the temporal pass reads as a motion unknown (`followedVector`); so does a
 * point the last image saw behind its eye.
 */
export const LAYER_MOTION_WGSL = wgslBlock(
  'LAYER_MOTION_WGSL',
  [],
  `
struct LayerMotionView{now:mat4x4f,before:mat4x4f,render:vec4f}
@group(${LAYER_MOTION_GROUP}) @binding(${LAYER_MOTION_BINDINGS.view}) var<uniform> layerMotionView:LayerMotionView;
@group(${LAYER_MOTION_GROUP}) @binding(${LAYER_MOTION_BINDINGS.motions}) var<storage,read> layerMotions:array<mat4x4f>;
fn layerMotionOf(world:vec3f,item:u32)->vec2f{
 let before=layerMotionView.before*(layerMotions[item]*vec4f(world,1.0));
 if(before.w<=0.0){return vec2f(${NO_LAYER_MOTION}.0);}
 let now=layerMotionView.now*vec4f(world,1.0);
 return (now.xy/now.w-before.xy/before.w)*vec2f(0.5,-0.5)*layerMotionView.render.xy;
}`,
)

/** The layout of the group the layers' motion pass binds (`LAYER_MOTION_GROUP`): its view and the
 *  items' motion, read by the fragments. */
export const layerMotionLayout = oncePerDevice((device: GPUDevice) =>
  device.createBindGroupLayout({
    label: 'Trillion3D layers motion',
    entries: [
      {
        binding: LAYER_MOTION_BINDINGS.view,
        visibility: GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform' },
      },
      {
        binding: LAYER_MOTION_BINDINGS.motions,
        visibility: GPUShaderStage.FRAGMENT,
        buffer: { type: 'read-only-storage' },
      },
    ],
  }),
)
