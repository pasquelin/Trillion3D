import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { spCoefficientTexel } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { INTEGRATE_TILE_SIDE } from '../../../lighting/bounce/screen/screenProbeLayout.ts'

/** @internal The probes along a side of a workgroup's tile of their coefficients (`spCoefficientTile`): those its pixels can read, at the jitter of a
 *  tile or less. */
export const PROBE_TILE_SIDE = 5
/** The coefficients a probe keeps: its nine spherical harmonics. */
const COEFFICIENTS = 9
/** The threads of an integration's workgroup, which fill the tile together. */
const LANES = INTEGRATE_TILE_SIDE * INTEGRATE_TILE_SIDE

/** `spCoefficientAt(atlas, k)`, the coefficient `k` of the probe at the atlas place `atlas`, read from the irradiance texture: what every
 *  program that holds no tile of the coefficients reads (`spPickedIrradiance`, `spProbeLuminance`), the default `spCoefficientTile` replaces. */
export const spCoefficientAtTexture = (extraAo: boolean) =>
  wgslBlock(
    'SP_COEFFICIENT_AT',
    [spCoefficientTexel(extraAo)],
    'fn spCoefficientAt(atlas:vec2u,k:u32)->vec3f{return textureLoad(probeIrradiance,spCoefficientTexel(atlas,k),0).rgb;}',
    { weak: true },
  )

/**
 * THE WORKGROUP'S TILE OF THE PROBES' COEFFICIENTS (`spFillCoefficientTile`, `spCoefficientAt`), the nine coefficients of the `PROBE_TILE_SIDE`²
 * probes of the atlas the pixels of an integration's workgroup can read, loaded once for its 64 pixels. Its names are its own: every screen
 * probe program already declares `spProbeTile` (`commonWgsl.ts`, the tile a probe stands in). A pixel reads the four probes round the point it is jittered
 * to (`spInterpolation`: its pixel less the tile's jitter, under a tile's side, plus its own, a tile's side times the jitter width at most),
 * each probe's nine coefficients (`spAddCoefficients`) and its first again for the four's spread (`spProbeLuminance`): 40 texture loads a lit
 * pixel, 76 for a sheet lit from its back, some 2600 a workgroup, where the workgroup's pixels read 25 probes at most between them. The tile
 * starts at the probe of the workgroup's first pixel less a tile's side and its jitter (`spCoefficientTileOriginOf`, held to the atlas), each
 * thread loading its share of its 225 texels before the barrier of its kernel (`spIntegrateTile`); a probe the tile holds is read from the
 * workgroup's memory, any other — an adaptive probe's row, a jitter wider than a tile — from the texture, as before: the same texel either way,
 * so the same coefficients and the same sums, bit for bit. Where the probes keep an octahedral irradiance no coefficient is read and none is
 * loaded. Cost: 225 loads and 3.6 KiB of the workgroup's memory; saved, the loads of the coefficients of every probe a pixel reads in the tile.
 */
export const spCoefficientTile = (extraAo: boolean) =>
  wgslBlock(
    'SP_COEFFICIENT_AT',
    [spCoefficientTexel(extraAo)],
    `const SP_COEFFICIENT_TILE:i32=${PROBE_TILE_SIDE};
const SP_COEFFICIENT_TILE_TEXELS:u32=${PROBE_TILE_SIDE * PROBE_TILE_SIDE * COEFFICIENTS}u;
var<workgroup> spCoefficientTile:array<vec3f,SP_COEFFICIENT_TILE_TEXELS>;
/** The atlas place of the tile's first probe, none before the fill (no probe lies there: every read goes to the texture). */
var<private> spCoefficientTileOrigin:vec2i=vec2i(-1048576);
/** The probe the tile of a workgroup whose first pixel is \`first\` starts at: that of its pixel a tile's side and its jitter before, held to the atlas. */
fn spCoefficientTileOriginOf(first:vec2u)->vec2i{
 let side=f32(sp.size.z);
 let reach=side*(1.0+max(sp.spatial.z,0.0));
 return vec2i(floor(max(vec2f(first)-vec2f(reach),vec2f(0.0))/side));
}
/** The tile of the workgroup whose first pixel is \`first\`, the thread \`lane\` loading its share of the texels; none where the probes keep
 *  no coefficient, the origin then left where no probe lies. */
fn spFillCoefficientTile(first:vec2u,lane:u32){
 if(spFlag(SP_FLAG_OCTAHEDRAL)){return;}
 spCoefficientTileOrigin=spCoefficientTileOriginOf(first);
 for(var t=lane;t<SP_COEFFICIENT_TILE_TEXELS;t+=${LANES}u){
  let probe=i32(t/${COEFFICIENTS}u);
  let atlas=vec2u(spCoefficientTileOrigin+vec2i(probe%SP_COEFFICIENT_TILE,probe/SP_COEFFICIENT_TILE));
  spCoefficientTile[t]=textureLoad(probeIrradiance,spCoefficientTexel(atlas,t%${COEFFICIENTS}u),0).rgb;
 }
}
fn spCoefficientAt(atlas:vec2u,k:u32)->vec3f{
 let at=vec2i(atlas)-spCoefficientTileOrigin;
 if(all(at>=vec2i(0))&&all(at<vec2i(SP_COEFFICIENT_TILE))){return spCoefficientTile[u32(at.y*SP_COEFFICIENT_TILE+at.x)*${COEFFICIENTS}u+k];}
 return textureLoad(probeIrradiance,spCoefficientTexel(atlas,k),0).rgb;
}`,
  )
