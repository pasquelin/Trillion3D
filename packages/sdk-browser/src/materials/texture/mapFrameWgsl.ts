import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { unitOrZero } from '../../../../math/src/wgsl/inverseTranspose.ts'
import { COTANGENT_FRAME_WGSL } from '../../geometry/cluster/cotangentFrameWgsl.ts'
import { SAMPLE_TRANSFORMED } from './sampling.ts'

/**
 * The frame rebuilt from a triangle of a map read through a UV transform: the cotangent frame of
 * the deltas the transform's linear part, columns `c0`, `c1`, makes of the coordinate's — what the
 * triangle gives once its coordinates are written transformed; the identity's deltas, bit for bit
 * the untransformed frame. No atlas read: the one rule the HLOD bake prints for its own sources'
 * maps (`scripts/build/shared-rules/bakeFrame.ts`).
 */
export const UV_COTANGENT_FRAME_WGSL = wgslBlock(
  'UV_COTANGENT_FRAME_WGSL',
  [COTANGENT_FRAME_WGSL],
  `/** The cotangent frame about \`N\` of the deltas \`duv1\`, \`duv2\` along \`e1\`, \`e2\` of a
 *  coordinate read through the linear part of columns \`c0\`, \`c1\`. */
fn uvCotangentFrame(N:vec3f,e1:vec3f,e2:vec3f,duv1:vec2f,duv2:vec2f,c0:vec2f,c1:vec2f)->CotangentFrame{
 return cotangentFrame(N,e1,e2,c0*duv1.x+c1*duv1.y,c0*duv2.x+c1*duv2.y);
}`,
)

/**
 * THE FRAME A MAP OF TANGENT-SPACE NORMALS BENDS IN, THROUGH ITS UV TRANSFORM. A map read through
 * a transform (`Texture.transform`: repeat, offset, rotation, glTF's `KHR_texture_transform`) holds
 * its texels in the frame of the transformed coordinate, not of the one the geometry carries:
 * turned a quarter, a map bent in the geometry's frame lights its reliefs from the wrong side. So
 * the frame turns with the read, the way the read turns the coordinate:
 *
 * - rebuilt from the triangle (`cotangentFrame`), it is the frame of the transformed deltas — the
 *   frame the triangle gives once its coordinates are written transformed, exactly;
 * - stored by the page (unit tangents), each vector is carried as the transformed coordinate's
 *   gradient and kept unit (`storedUvFrame`): exact for a turn, a uniform scale and a mirror; a
 *   stretch along the axes leaves it as it is, as a stored frame reads no stretch of its UVs.
 *
 * The linear part alone moves a frame, an offset none. A map its read takes untransformed — a slot
 * without the transform flag, or a read without its filter rule (`sampled` false,
 * `../virtual/atlas/atlasReadWgsl.ts`) — keeps its frame, at the cost of one bit test. The host
 * declares the data atlas's `dataSlot` and `dataUvTransform`.
 */
export const MAP_FRAME_WGSL = wgslBlock(
  'MAP_FRAME_WGSL',
  [UV_COTANGENT_FRAME_WGSL, unitOrZero],
  `/** A stored frame \`f\` turned into the frame of the coordinate transformed by the linear part
 *  of columns \`c0\`, \`c1\`. \`e1\`, \`e2\` are two displacements of the point, \`duv1\`, \`duv2\`
 *  the coordinate's deltas along them: whether the frame turns as the coordinate does, its
 *  bitangent along +v, or the other way, along −v as glTF stores it (\`h\`). */
fn storedUvFrame(f:CotangentFrame,c0:vec2f,c1:vec2f,e1:vec3f,e2:vec3f,duv1:vec2f,duv2:vec2f)->CotangentFrame{
 let h=select(-1.0,1.0,dot(cross(f.T,f.B),cross(e1,e2))*(duv1.x*duv2.y-duv1.y*duv2.x)>=0.0);
 return CotangentFrame(unitOrZero(f.T*c0.x+f.B*(c1.x*h)),unitOrZero(f.T*(c0.y*h)+f.B*c1.y));
}
/** Whether data map \`slot\` is read through its UV transform: the read's rule (\`sampled\`), and
 *  the slot's flag. */
fn dataMapTurned(slot:u32,sampled:bool)->bool{return sampled&&(dataSlot(slot).sampling&${SAMPLE_TRANSFORMED}u)!=0u;}
/** The frame data map \`slot\` bends its normals in, about the normal \`N\`: the page's
 *  \`tangents\` where it stores them (\`stored\`), else the frame of the deltas \`duv1\`, \`duv2\`
 *  of the map's UV set along \`e1\`, \`e2\`; either turned by the map's UV transform. */
fn dataMapFrame(slot:u32,sampled:bool,N:vec3f,e1:vec3f,e2:vec3f,duv1:vec2f,duv2:vec2f,tangents:CotangentFrame,stored:bool)->CotangentFrame{
 if(!dataMapTurned(slot,sampled)){
  if(stored){return tangents;}
  return cotangentFrame(N,e1,e2,duv1,duv2);
 }
 let x=dataUvTransform(slot);
 if(stored){return storedUvFrame(tangents,x[0],x[1],e1,e2,duv1,duv2);}
 return uvCotangentFrame(N,e1,e2,duv1,duv2,x[0],x[1]);
}`,
)
