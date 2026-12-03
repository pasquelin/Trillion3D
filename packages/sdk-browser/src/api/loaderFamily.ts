import { checked } from '../geometry/cluster/checked.ts'
import { EngineError } from '../../../sdk-core/src/contracts/cache.ts'
import { fetchDecoded } from '../materials/texture/decode.ts'
import { texture } from '../materials/live/index.ts'
import { families } from '../session/host/families.ts'
import type { LightProfile } from '../../../sdk-core/src/world/light/lightProfile.ts'

/** How a loader read goes: `signal` lets it go — a read the network fails waits for it —, its
 *  promise rejected with its reason. An options object, never a place: a loader handed to
 *  `Array.map` takes its index for nothing. */
export type LoaderReadOptions = {
  /** Lets the read go: its promise is rejected with the signal's reason. */
  signal?: AbortSignal
}

/** The signal of `options` for the read of `named`, none for what is no options object (an index
 *  `Array.map` hands); a signal given in the options' place is refused by name (`INVALID_OPTIONS`):
 *  dropped, it would let nothing go. `url` is the address its refusal states, `null` for bytes. */
function signalOf(named: string, options?: LoaderReadOptions, url: string | null = named) {
  if (options instanceof AbortSignal)
    throw new EngineError(
      'INVALID_OPTIONS',
      `${named}: options is an AbortSignal, no options object: write { signal }`,
      url === null ? {} : { url },
    )
  return typeof options === 'object' && !Array.isArray(options) ? options?.signal : undefined
}

/** The picture at `url`, fetched and decoded by the engine's one decoder (`fetchDecoded`), till
 *  the signal of `options` lets it go. */
const rawBitmap = async (url: string, options?: LoaderReadOptions) =>
  fetchDecoded(url, signalOf(url, options))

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
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   */
  texture: async (url: string, options?: LoaderReadOptions) =>
    texture.image(await rawBitmap(url, options)),
  /**
   * Fetches six pictures and makes a cube texture: faces `+x, -x, +y, -y, +z, -z`.
   * @param urls - Where the six pictures are.
   * @param options - `signal` lets the reads go (`LoaderReadOptions`).
   */
  cubeTexture: async (urls: string[], options?: LoaderReadOptions) =>
    texture.cube(await Promise.all(urls.map((url) => rawBitmap(url, options)))),
  /**
   * Fetches a picture and decodes it into an `ImageBitmap`, by the engine's one decoder
   * (`materials/texture/decode.ts`): the pixels the file stores, neither colour-converted nor premultiplied.
   * @param url - Where the picture is.
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   */
  imageBitmap: rawBitmap,
  /**
   * Fetches a file as text, bytes or JSON. A read the network fails waits for it: the signal of
   * `options` gets its caller out. The options, or a signal, given where `as` goes are refused by
   * name (`INVALID_OPTIONS`), as a signal given in the options' place is.
   * @param url - Where the file is.
   * @param as - How to read it: text, bytes or JSON.
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   */
  async file(
    url: string,
    as: 'text' | 'arraybuffer' | 'json' = 'text',
    options?: LoaderReadOptions,
  ) {
    // An index `Array.map` hands there reads as text; an object is options that would be dropped.
    if (typeof as === 'object' && as !== null)
      throw new EngineError(
        'INVALID_OPTIONS',
        `${url}: options stand where how to read the file goes: write { signal } after 'text', 'arraybuffer' or 'json'`,
        { url },
      )
    const response = await checked(url, signalOf(url, options))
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
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   * @example const steps = await loader.sound('steps.ogg'); hero.add(object.sound(steps, { loop: true }));
   */
  async sound(url: string, options?: LoaderReadOptions): Promise<AudioBuffer> {
    const bytes = await (await checked(url, signalOf(url, options))).arrayBuffer()
    return (await families.pageAudio.load()).decodeSound(bytes)
  },
  /**
   * Reads an IES photometric file (IESNA LM-63) into a light profile any point or spot light wears (`light.iesProfile = profile`):
   * read by the rules the compiler reads a scene's profiles with, the reader fetched by the first file. A file the reader refuses is
   * refused by name (`INVALID_SCENE_LIGHT`).
   * @param source - Where the file is, or its bytes.
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   * @example spot.iesProfile = await loader.lightProfile('/lamps/downlight.ies');
   */
  async lightProfile(
    source: string | ArrayBuffer | ArrayBufferView,
    options?: LoaderReadOptions,
  ): Promise<LightProfile> {
    // Its options are checked whatever the source: bytes need no signal, one given wrong is said.
    const signal =
      typeof source === 'string'
        ? signalOf(source, options)
        : signalOf('a light profile’s bytes', options, null)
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
   * @param options - `signal` lets the read go (`LoaderReadOptions`).
   */
  async data(url: string, options?: LoaderReadOptions) {
    const map = texture.image(await rawBitmap(url, options))
    map.colorSpace = 'linear'
    return map
  },
}
