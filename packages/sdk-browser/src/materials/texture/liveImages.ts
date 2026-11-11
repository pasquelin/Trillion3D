import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'

/**
 * THE TEXTURE RECORDS A LIVE PICTURE DRAWS IN PLACE OF THEIR COOKED CHAIN: a compiled model's
 * image replaced (`LoadedModel.setImage`), as Unreal updates a texture asset's resource in place
 * (`UTexture::UpdateResource`) for every material that samples it. The catalogue lays such a record
 * out from its picture, never from its chain (`../virtual/catalogue.ts`); a slot laid out the other
 * way no longer fits it (`../virtual/live.ts`, `pictureFits`), and takes a new one. Held weakly: a
 * record let go is forgotten.
 */
export const liveImages = new WeakSet<Texture>()

/**
 * THE TEXTURE RECORDS A MODEL'S IMAGE WAS EVER SHOWN LIVE IN, live still or given back (`liveImages`
 * holds those live now): a copy in place of their picture — a picture given again at its size, or
 * one given back at the live one's, over a chain or not — is what the surface cache's cards and a
 * path traced image follow (`../virtual/sources/sources.ts`, `refreshHost`). A page's canvas or
 * video, copied image after image, is not: following it would draw the cards again and start the
 * path traced image over at each. Held weakly.
 */
export const writtenImages = new WeakSet<Texture>()
