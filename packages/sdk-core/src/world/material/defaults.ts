/** A Phong surface's exponent, and a physical one's index of refraction, where none is declared:
 *  the kinds start from them (`materialKinds.ts`, which `Material` reads) and a surface record reads them
 *  (`../../../../sdk-browser/src/geometry/pages/surfaceRecord.ts`). Engine values, out of the public family. */
export const DEFAULT_SHININESS = 30
export const DEFAULT_IOR = 1.5
