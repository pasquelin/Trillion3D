/**
 * A NORMAL MAP AS A GLTF READER BENDS IT BACK. A reader bends a map by its `scale` on both axes in
 * the frame the primitive's `TANGENT` gives, and by `-scale` on the second where the primitive has
 * none and it rebuilds the frame from the triangle: glTF's tangents run their bitangent along −v,
 * the rebuilt frame along +v (`storedUvFrame`). The engine reads it so: the compiler turns the
 * second factor for a primitive without `TANGENT` (`normalScaleY`,
 * `asset-compiler-rust/src/compiler/tables/materials.rs`, the clear coat's `clearcoatNormalScale` in
 * `scene/host/prepared/materials.ts`), and its record keeps it per frame (`frameNormalScaleY`). A
 * page's map is bent by its own `normalScale.y` in either frame. So the map is written with its
 * green turned where the reader's second factor and the engine's differ in sign — a picture of its
 * own (`turnedPicture`) —, its `scale` the first factor; a second factor of another size is told
 * (`normal-scale`). A picture sampled flipped (`flipY`) is written with its rows turned (`png.ts`),
 * so each coordinate reads the same texel: the flip does not enter.
 */
import type { Material } from '../../../../../sdk-core/src/world/material/material.ts'
import type { Texture } from '../../../../../sdk-core/src/world/texture/texture.ts'
import { skip, type ExportContext, type Wearer } from './context.ts'
import { textureInfo } from './textures.ts'
import { turnedPicture } from './pictures.ts'

/** The texture info and `scale` of `m`'s normal map `field`, which the engine bends by `scale` on
 *  each axis, as `wearer`'s reader bends it back; none when it is not written. Two factors of
 *  different sizes are told by the name of the strength (`normalMap`'s `normalScale`). */
export function normalTexture(
  context: ExportContext,
  m: Material,
  field: string,
  scale: { readonly x: number; readonly y: number },
  wearer: Wearer,
) {
  const texture = m[field] as Texture | null | undefined
  if (!texture?.isTexture) return undefined
  const read = wearer.tangents ? scale.x : -scale.x
  const picture = read * scale.y < 0 ? turnedPicture(context, texture) : undefined
  const info = textureInfo(context, m, field, wearer, picture)
  if (!info) return undefined
  if (Math.abs(scale.y) !== Math.abs(scale.x))
    skip(context, m, 'normal-scale', field.replace(/Map$/, 'Scale'))
  return { ...info, ...(scale.x !== 1 && { scale: scale.x }) }
}
