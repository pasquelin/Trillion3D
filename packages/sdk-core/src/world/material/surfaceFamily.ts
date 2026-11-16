/** The families a surface is declared in: a scene's unlit, standard and physical ones, and the
 *  others a world draws — the shadow catcher among them. The surface model reads the family
 *  (`../../../../sdk-browser/src/materials/surface/surfaceModel.ts`). */
export type SurfaceFamily =
  'basic' | 'standard' | 'physical' | 'lambert' | 'phong' | 'normal' | 'matcap' | 'depth' | 'shadow'

/** The family of each kind that is not physical: what the engine lights it as, and what a glTF
 *  export writes it as (`../../../../sdk-browser/src/modules/gltfExport/materials.ts`). A kind
 *  outside it is a standard surface, or a physical one by its parameters. */
export const KIND_FAMILIES: Readonly<Record<string, SurfaceFamily>> = {
  meshBasic: 'basic',
  line: 'basic',
  lineDashed: 'basic',
  points: 'basic',
  sprite: 'basic',
  shadow: 'shadow',
  meshLambert: 'lambert',
  meshPhong: 'phong',
  meshNormal: 'normal',
  meshMatcap: 'matcap',
  meshDepth: 'depth',
}

/** The surface kinds outside `KIND_FAMILIES`: lit as a standard surface, or a physical one by their
 *  parameters (`material.meshStandard`, `meshPhysical`, `meshToon`, `shader`). */
const PHYSICAL_KINDS: readonly string[] = ['meshStandard', 'meshPhysical', 'meshToon', 'shader']

/** The family a surface of `kind` is declared in, a physical one beyond `KIND_FAMILIES`; none for a
 *  kind of another domain (a volume, a light function, a post-process or decal material) or no kind
 *  at all. */
export const surfaceFamilyOf = (kind: string): SurfaceFamily | undefined =>
  Object.hasOwn(KIND_FAMILIES, kind)
    ? KIND_FAMILIES[kind]
    : PHYSICAL_KINDS.includes(kind)
      ? 'physical'
      : undefined

/** Whether a family carries the metal-rough parameters: a standard or a physical one. */
export const metalRoughFamily = (family: SurfaceFamily) =>
  family === 'standard' || family === 'physical'

/** True when the family's model is lit by the scene's lights: a Phong surface is the standard
 *  model; a shadow catcher reads their shadows. */
export const litFamily = (family: SurfaceFamily) =>
  family === 'lambert' || metalRoughFamily(family) || family === 'phong' || family === 'shadow'

/** The families that draw the material's colour, and so can wear a graph: a normal, depth, matcap or
 *  shadow surface shows something other than what a graph computes. */
export const GRAPH_FAMILIES: ReadonlySet<SurfaceFamily> = new Set<SurfaceFamily>([
  'basic',
  'standard',
  'physical',
  'lambert',
  'phong',
])

/** The maps a surface's model may leave unread, by name. */
export const DECLARED_MAPS = ['gradientMap', 'map', 'normalMap'] as const
/** The maps a surface's model may leave unread (`DECLARED_MAPS`), as a material or a declaration
 *  holds them. */
export type DeclaredMaps = { [M in (typeof DECLARED_MAPS)[number]]?: unknown }

/**
 * Why a surface of `family` names a map its model never reads, or `undefined`: a tone ramp, which no
 * model reads, a matcap's colour map — its picture is `matcap` —, the normal map of a surface drawn
 * unlit (`litFamily`). The one rule: a material refuses such a map at its creation and at a later
 * write (`Material`), and the surface record a declaration that holds one
 * (`../../../../sdk-browser/src/geometry/pages/surfaceRecord.ts`), so no surface drops one from the
 * image.
 */
export function unreadMapRefusal(family: SurfaceFamily, maps: DeclaredMaps) {
  const named = (map: string) =>
    `material ${family} declares a ${map} its surface model never reads`
  if (maps.gradientMap) return named('gradientMap')
  if (family === 'matcap' && maps.map) return named('map')
  if (maps.normalMap && !litFamily(family)) return named('normalMap')
}
