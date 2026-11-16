/**
 * The hair strands' door to a session: the reader of their file (`hairStrands.bin`) a cache whose
 * scene carries strands is given, called by the first image that draws them. The session's bundle
 * holds the reader and the file's parser alone, no pass of the strands, so the reader has a door of
 * its own. The part's one file stands at the module's root (`../strandsLoad.ts`) until the tree
 * move joins it to this folder (`check:module-borders`).
 */
export { hairStrandsReader, type HairStrandsReader } from '../strandsLoad.ts'
