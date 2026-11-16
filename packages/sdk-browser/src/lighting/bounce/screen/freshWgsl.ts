import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { downsampleBase } from '../../../../../math/src/wgsl/sampling.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'

/** Where a pixel finds what the integration left of it: its own texel where the integration is not downsampled (`integrate`
 *  one), else the one of the four round it that its offset names (`downsampleBase`, the same cell the offset was picked from
 *  in `stochasticWgsl.ts`, the offset past it, held to the integration's texels) and whether the four could stand for it. The
 *  offsets are a sampled texture at `offsets` of group 0: the integration's light, rough specular and back in one texel left
 *  the room, and the stage's storage textures are the words it writes. */
const spFreshAt = (integrate: number, offsets: number) =>
  wgslBlock(
    `spFreshAt(${integrate}, ${offsets})`,
    integrate > 1 ? [downsampleBase] : [],
    `/** The texel of the integration a pixel reads, and whether it could stand for the pixel. */
struct SpFreshAt{texel:vec2i,valid:bool,}
${
  integrate > 1
    ? `@group(0) @binding(${offsets}) var offsetsIn:texture_2d<u32>;
fn spFreshLast()->vec2i{return (vec2i(sp.size.xy)+vec2i(${integrate - 1}))/vec2i(${integrate})-vec2i(1);}
fn spFreshAt(at:vec2i)->SpFreshAt{
 let word=textureLoad(offsetsIn,at,0).r;
 let texel=downsampleBase(at,${integrate})+vec2i(i32(word&1u),i32((word>>1u)&1u));
 return SpFreshAt(clamp(texel,vec2i(0),spFreshLast()),(word&4u)!=0u);
}`
    : `fn spFreshAt(at:vec2i)->SpFreshAt{return SpFreshAt(at,true);}`
}`,
  )

/** What the integration left of a pixel at its texel \`texel\` (\`spFreshOf\`), the four words of its one texel
 *  (\`SCREEN_PROBE_FORMATS.integrated\`, at `integrated` of group 0; the offsets of a downsampled integration at `offsets`):
 *  its light, then the share of it that moves and, below zero, that its probes only estimated it (\`noise\`) as half floats,
 *  then its rough specular and its back. */
export const spFresh = (integrate: number, integrated: number, offsets: number) =>
  wgslBlock(
    `spFresh(${integrate}, ${integrated}, ${offsets})`,
    [spFreshAt(integrate, offsets), unpackLight],
    `@group(0) @binding(${integrated}) var integratedIn:texture_2d<u32>;
struct SpFresh{light:vec4f,rough:vec3f,back:vec3f,noise:f32,}
fn spFreshOf(texel:vec2i)->SpFresh{
 let words=textureLoad(integratedIn,texel,0);
 let share=unpack2x16float(words.y);
 return SpFresh(vec4f(unpackLight(words.x),share.x),unpackLight(words.z),unpackLight(words.w),share.y);
}`,
  )
