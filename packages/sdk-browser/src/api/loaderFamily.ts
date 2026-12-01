import { checked } from '../geometry/cluster/checked.ts'
import { fetchDecoded } from '../materials/texture/decode.ts'
import { texture } from '../materials/live/index.ts'
import { families } from '../session/host/families.ts'
import type { LightProfile } from '../../../sdk-core/src/world/light/lightProfile.ts'

/** The picture at `url`, fetched and decoded by the engine's one decoder (`fetchDecoded`), till
 *  `signal` lets it go — a read the network fails waits for it. */
const rawBitmap = (url: string, signal?: AbortSignal) => fetchDecoded(url, signal)

/**
 * The `loader` family: files fetched and turned into what a scene uses. A file is read through
 * the engine's checked fetch (`geometry/cluster/checked.ts`), which refuses a failed response by its status;
 * a picture is decoded by the engine's one decoder: the pixels the file stores, neither
 * colour-converted nor premultiplied, as every image the engine samples.
 *
 * A picture file's first row is its top. A glTF's coordinates run down from that row (v = 0 at
 * the top), and the scene importer reads its pictures as they are; a page's geometry runs its
 * coordinates up (`geometry.*`: v = 1 at the top), so every picture these loaders make — colour
 * or data — is read turned (`flipY`): a normal map loaded beside its colour map lies on the
 * same coordinates as it.
 */
export const loader = {
  /**
   * Fetches a picture and makes a colour texture of it.
   * @param url - Where the picture is.
   * @param signal - Lets the read go — one the network fails waits for it —: it rejects with its
   * reason.
   */
  texture: async (url: string, signal?: AbortSignal) => texture.image(await rawBitmap(url, signal)),
  /**
   * Fetches six pictures and makes a cube texture: faces `+x, -x, +y, -y, +z, -z`.
   * @param urls - Where the six pictures are.
   * @param signal - Lets the reads go: it rejects with its reason.
   */
  cubeTexture: async (urls: string[], signal?: AbortSignal) =>
    texture.cube(await Promise.all(urls.map((url) => rawBitmap(url, signal)))),
  /**
   * Fetches a picture and decodes it into an `ImageBitmap`, by the engine's one decoder
   * (`materials/texture/decode.ts`): the pixels the file stores, neither colour-converted nor premultiplied.
   * @param url - Where the picture is.
   * @param signal - Lets the read go: it rejects with its reason.
   */
  imageBitmap: rawBitmap,
  /**
   * Fetches a file as text, bytes or JSON. A read the network fails waits for it: `signal` gets
   * its caller out.
   * @param url - Where the file is.
   * @param as - How to read it: text, bytes or JSON.
   * @param signal - Lets the read go: it rejects with its reason.
   */
  async file(url: string, as: 'text' | 'arraybuffer' | 'json' = 'text', signal?: AbortSignal) {
    const response = await checked(url, signal)
    return as === 'json'
      ? response.json()
      : as === 'arraybuffer'
        ? response.arrayBuffer()
        : response.text()
  },
  /**
   * Fetches an audio file (WAV, Ogg, MP3: what the browser reads) and decodes its samples for
   * `object.sound`, on the page's one `AudioContext`: the page's audio (`pageAudio`, a small family
   * that is no module's) and the context are fetched and made by the first one, whatever the
   * worlds' audio module says.
   * @param url - Where the file is.
   * @param signal - Lets the read go — one the network fails waits for it —: it rejects with its
   * reason.
   * @example const steps = await loader.sound('steps.ogg'); hero.add(object.sound(steps, { loop: true }));
   */
  async sound(url: string, signal?: AbortSignal): Promise<AudioBuffer> {
    const bytes = await (await checked(url, signal)).arrayBuffer()
    return (await families.pageAudio.load()).decodeSound(bytes)
  },
  /**
   * Reads an IES photometric file (IESNA LM-63) into a light profile any point or spot light wears (`light.iesProfile = profile`):
   * read by the rules the compiler reads a scene's profiles with, the reader fetched by the first file. A file the reader refuses is
   * refused by name (`INVALID_SCENE_LIGHT`).
   * @param source - Where the file is, or its bytes.
   * @param signal - Lets the read go — one the network fails waits for it —: it rejects with its
   * reason.
   * @example spot.iesProfile = await loader.lightProfile('/lamps/downlight.ies');
   */
  async lightProfile(
    source: string | ArrayBuffer | ArrayBufferView,
    signal?: AbortSignal,
  ): Promise<LightProfile> {
    // The file is asked for as its reader is fetched, not after it.
    const [file, reader] = await Promise.all([
      typeof source === 'string' ? checked(source, signal) : source,
      families.lightProfile.load(),
    ])
    return reader.lightProfileOf(file)
  },
  /**
   * An image file read as linear RGBA numbers: a data texture. Its picture is the bitmap the
   * engine's one decoder gives (`imageBitmap`), copied to the GPU as the file stores it — no canvas
   * between, which would premultiply it and lose the colour of a transparent pixel: a normal,
   * roughness or packed mask map keeps every number, its alpha too. Read turned as
   * `loader.texture` reads a picture (`flipY`): it lines up with the colour map beside it.
   * @param url - Where the picture is.
   * @param signal - Lets the read go: it rejects with its reason.
   */
  async data(url: string, signal?: AbortSignal) {
    const map = texture.image(await rawBitmap(url, signal))
    map.colorSpace = 'linear'
    return map
  },
}
