import { HALF_MAX } from '../../../../../math/src/constants.ts'
import { SCENE_CUBE_TURN } from './cubeTurn.ts'

/**
 * A CUBEMAP HELD AS FULL FLOATS, CONVERTED TO HALF FLOATS ON THE GPU (`cubeHalf.ts`): the float cube the peak was found over is the
 * source, each texel times the fit's scale (`SkyLightCubemapFit.cube`) and held to what a half float holds, as `rgbToHalfRgba` does on
 * the CPU, so the cube goes up once. The float cube is the page's, in the scene's axes: each texel is read where `SCENE_CUBE_TURN` finds it.
 */

/** The conversion's entry: one texel of the first mip of a face. */
export const CUBE_HALF_ENTRY = 'convertCubeHalf'

/** Where the conversion's bindings lie in group 0. */
export const CUBE_HALF_BINDINGS = { source: 0, half: 1, fit: 2 } as const

/** `SCENE_CUBE_TURN` as the conversion reads it: the page's face, and its three switches. */
const TURNS = SCENE_CUBE_TURN.map(
  ({ face, swap, flipX, flipY }) => `vec4u(${face},${+swap},${+flipX},${+flipY})`,
).join(',')

/** The conversion of the whole first mip, the six faces along z; the scale is the first float of the uniform. */
export const cubeHalfShader = () =>
  `const HALF_TURNS=array<vec4u,6>(${TURNS});
@group(0) @binding(${CUBE_HALF_BINDINGS.source}) var halfSource:texture_2d_array<f32>;
@group(0) @binding(${CUBE_HALF_BINDINGS.half}) var halfTarget:texture_storage_2d_array<rgba16float,write>;
@group(0) @binding(${CUBE_HALF_BINDINGS.fit}) var<uniform> halfFit:vec4f;
@compute @workgroup_size(8,8,1)
fn ${CUBE_HALF_ENTRY}(@builtin(global_invocation_id) id:vec3u){
 let side=textureDimensions(halfTarget).x;
 if(id.x>=side||id.y>=side){return;}
 let turn=HALF_TURNS[id.z];
 let along=select(id.xy,id.yx,turn.y==1u);
 let at=vec2u(select(along.x,side-1u-along.x,turn.z==1u),select(along.y,side-1u-along.y,turn.w==1u));
 let rgb=min(textureLoad(halfSource,at,turn.x,0).rgb*halfFit.x,vec3f(${HALF_MAX}.0));
 textureStore(halfTarget,id.xy,id.z,vec4f(rgb,1.0));
}`
