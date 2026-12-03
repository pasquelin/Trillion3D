import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { SP_BENT_WGSL } from '../../../lighting/bounce/screen/historyWgsl.ts'
import { SP_OCCLUSION_CELLS } from './occlusionWgsl.ts'

/** The occlusion texels of this image: the texel the search wrote at a cell, loaded as the pass keeps it (\`spOcclusionTexel\`), or
 *  as the word it is (\`spOcclusionWord\`, the amount's bits where the level keeps it alone) and that word's texel (\`spOcclusionOfWord\`). */
const spOcclusionLoad = (
  binding: number,
  bentNormal: boolean,
) => `@group(0) @binding(${binding}) var occlusionIn:texture_2d<${bentNormal ? 'u32' : 'f32'}>;
fn spOcclusionLast()->vec2i{return (vec2i(sp.size.xy)-vec2i(1))/vec2i(i32(SP_OCCLUSION_DOWNSAMPLE));}
fn spOcclusionWord(cell:vec2i)->u32{
 let at=clamp(cell,vec2i(0),spOcclusionLast());
 ${bentNormal ? 'return textureLoad(occlusionIn,at,0).r;' : 'return bitcast<u32>(textureLoad(occlusionIn,at,0).r);'}
}
fn spOcclusionOfWord(word:u32)->vec4f{
 ${bentNormal ? 'return spBentUnpack(word);' : 'return vec4f(0.0,0.0,1.0,bitcast<f32>(word));'}
}
fn spOcclusionTexel(cell:vec2i)->vec4f{return spOcclusionOfWord(spOcclusionWord(cell));}`

/** The occlusion held to the setting at a pixel: the strength it applies with and the open sky it leaves. */
const spOcclusionSky = (
  bentNormal: boolean,
) => `/** How strongly the occlusion applies at a pixel: the setting's at a pixel with backface diffuse light (\`foliage\`), whole elsewhere. */
fn spStrengthOf(foliage:bool)->f32{return select(1.0,sp.foliage.x,foliage);}
/** The open sky of the pixel whose occlusion texel is \`cell\`, of normal \`N\` that weighs the directions of its rough specular: the occlusion held to the setting's intensity
 *  (\`sp.foliage.y\`) and the pixel's \`strength\`, its direction a unit vector (the surface's own normal where the level keeps the amount alone),
 *  none (the normal, all of it) where the occlusion is off or is not applied during the integration. */
fn spSkyAt(cell:vec2i,N:vec3f,strength:f32)->vec4f{
 if(!spFlag(SP_FLAG_OCCLUSION)||!spFlag(SP_FLAG_OCCLUSION_IN_INTEGRATION)){return vec4f(N,1.0);}
 let o=spOcclusionTexel(cell);
 let amount=mix(1.0,mix(1.0,o.w,sp.foliage.y),strength);
 ${bentNormal ? 'return vec4f(select(N,normalize(o.xyz),dot(o.xyz,o.xyz)>1e-8),amount);' : 'return vec4f(N,amount);'}
}`

/**
 * THE OCCLUSION OF THIS IMAGE at a pixel, as the search found it (`spOcclusionTexel`, the occlusion's own size being the image's
 * over its downsample), read at `binding` of group 0, with the full-size pixel each texel stands for (`spOcclusionPixel`). The texel
 * holds the direction of the open sky in `xyz` and the amount of it in `w` — with the bent normal the word the pass wrote
 * (`spBentUnpack`), else the amount alone and a direction that is none (`(0, 0, 1)` for every pixel) —; `spSkyAt` is the open sky it
 * leaves a pixel, its amount held to the setting's strength at the pixels with backface diffuse light (`spStrengthOf`) where the
 * integration applies it. The texel the temporal pass's pixels pick among the four round them is `occlusionCellsWgsl.ts`'s. The program
 * names the occlusion's downsample (`SP_OCCLUSION_DOWNSAMPLE`).
 */
export const spOcclusionRead = (binding: number, bentNormal: boolean) =>
  wgslBlock(
    `spOcclusionRead(${binding}, ${bentNormal})`,
    [SP_BENT_WGSL, SP_OCCLUSION_CELLS],
    [spOcclusionLoad(binding, bentNormal), spOcclusionSky(bentNormal)].join('\n'),
  )
