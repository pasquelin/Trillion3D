/**
 * The light profiles' door to a session: the reader of a cache's profile files a session is given
 * as it opens (`lightProfileReader`), which reads nothing until the frame's step over the atlas asks
 * it for a profile a light names, and the name a compiled profile file goes by
 * (`isCompiledProfile`). The session's bundle holds the reader and the file's decoder
 * alone, so the reader has a door of its own. The part's files stand at the module's root
 * (`../profileFile.ts`, `../profileCodec.ts`) until the tree move joins them to this folder
 * (`check:module-borders`).
 */
export { lightProfileReader, type LightProfileReader } from '../profileFile.ts'
export { isCompiledProfile } from '../profileCodec.ts'
