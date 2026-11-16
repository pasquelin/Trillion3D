/**
 * One HLOD layer as a host writes it, and the expert form that names the layers and the rules
 * assigning objects to them (`hlodAbi.ts` holds the values a layer's settings name,
 * `hlodApproximationAbi.ts` the settings of an `approximate` and of a `simplify` layer,
 * `meshBuildAbi.ts` a layer's `meshBuild`).
 */
import type {
  HlodBuilder,
  HlodEmptyTexels,
  HlodLodSelection,
  HlodMatchOf,
  HlodMergeUvMethod,
  HlodSizeFilter,
  HlodTextureSizing,
  HlodTranslucency,
  HlodWirePattern,
} from './hlodAbi.ts'
import type { HlodApproximation, HlodSimplifySettings } from './hlodApproximationAbi.ts'
import type { HlodMeshBuildWire } from './meshBuildAbi.ts'

/** One HLOD layer: its name, its builder, the layer its cells' actors are built by (`parent`;
 *  none at the top of a chain), and its builder's settings, each its default when left out. A
 *  builder refuses another's settings; a `merge` layer's atlas settings need `mergeMaterials`,
 *  and a sizing's setting its sizing. */
export interface HlodLayer {
  /** Its name, unique among the layers. */ name: string
  /** How it builds its actors. */ builder: HlodBuilder
  /** The layer its cells' actors are built by; none at the top of a chain. */ parent?: string
  /** An `approximate` layer's voxel, metres; left out, `DEFAULT_HLOD_ACCURACY`. */
  accuracy?: number
  /** An `approximate` layer's geometric deviation, metres: what its shell is simplified within;
   *  left out, `DEFAULT_HLOD_DEVIATION`. */
  deviation?: number
  /** The atlas side of an `approximate` layer, or of a `merge` layer merging its materials or a
   *  `simplify` layer sized `fixed` or `biased`, texels, a power of two; left out,
   *  `DEFAULT_HLOD_TEXTURE_SIZE`. */
  textureSize?: number
  /** An `approximate` layer's other settings, each defaulted. */
  approximation?: HlodApproximation
  /** A `simplify` layer's own settings, each defaulted. */
  simplification?: HlodSimplifySettings
  /** A `merge` layer's LOD of each source (`HLOD_LOD_SELECTIONS`), its merged mesh never
   *  simplified; `lowest` takes each source's fallback mesh: the source simplified to an error of a
   *  hundredth of the source's size, the square root of the smaller of twice its level-0 area and
   *  a quarter of its box's surface, stopping at 256 triangles at the latest (a source of 256 or
   *  fewer stays as it is).
   *  @defaultValue "calculate" */
  lodSelection?: HlodLodSelection
  /** The share of the view, above 0 and 1 at most, a source's bounding sphere spans when the LOD
   *  a `merge` layer's `calculate` takes is drawn. @defaultValue 0.25 */
  lodScreenSize?: number
  /** Whether a `merge` layer collapses equivalent materials — one definition under two names —
   *  into the first its sources name. @defaultValue true */
  collapseEquivalentMaterials?: boolean
  /** Whether a `merge` layer merges its sources' materials into one atlas, one cell per material
   *  and what it bakes on; otherwise each section wears its source's material. @defaultValue false */
  mergeMaterials?: boolean
  /** Whether a `merge` layer keeping its materials (no `mergeMaterials`) keeps its sources' vertex
   *  colours on its merged mesh, a source with none white; otherwise a source's tint does not ride
   *  the merged mesh. Refused beside `mergeMaterials`: the atlas of a layer merging its materials
   *  already holds its sources' vertex colours. @defaultValue false */
  bakeVertexColors?: boolean
  /** How an `approximate` layer, a `merge` layer merging its materials, or a `simplify` layer,
   *  sizes its atlas: `fixed`, `textureSize`; `texelDensity`, the power of two whose texels a metre
   *  over its mesh come nearest `texelsPerMetre`; `screenSize`, nearest those its bounding sphere
   *  spans filling `atlasScreenSize` of a 1920-texel view; `drawDistance`, where its actor is first
   *  drawn — these three 1024 texels at most (`MAX_AUTO_HLOD_TEXTURE_SIZE`). Every layer also takes `biased` — the normal map at `textureSize`, the base colour at
   *  half, 32 at least for an `approximate` or `simplify` layer and 8 for a `merge` layer, which
   *  also puts its tangent map at half, its other maps at a quarter, 16 at least and 4 — and
   *  `manual`, each map at its `mapSizes` side; an `approximate` layer's `textureSize` still
   *  sizes its views and packing whatever the sizing, a `merge` or `simplify` layer's sizes only
   *  a `fixed` or `biased` atlas. @defaultValue "fixed" */
  textureSizing?: HlodTextureSizing
  /** The texels a metre a `texelDensity` atlas aims for, 0.1 to 1024. @defaultValue 5 */
  texelsPerMetre?: number
  /** The share of the view a `screenSize` atlas's mesh is sized for, 0.01 to 1. @defaultValue 0.5 */
  atlasScreenSize?: number
  /** Each map's side in a `manual` atlas, texels, 16 to 8192, rounded up to a power of two; the
   *  atlas is baked at the largest and each map averaged down to its own. An `approximate` layer
   *  names `base`, `normal`, `roughness`, `metallic`, `specular` and `emissive`; a `merge` layer
   *  names all eleven; a `simplify` layer names the eight its transfer writes — `base`, `normal`,
   *  `roughness`, `metallic`, `specular`, `emissive`, `opacity` and `opacityMask`; the packed
   *  images take the largest side of the maps they pack that the layer bakes — the base colour
   *  with `opacity` or `opacityMask`, the metal-roughness map with its three, the anisotropy map
   *  with `tangent`. Each one left out, 1024. */
  mapSizes?: {
    base?: number
    normal?: number
    tangent?: number
    roughness?: number
    metallic?: number
    anisotropy?: number
    specular?: number
    emissive?: number
    opacity?: number
    opacityMask?: number
    ambientOcclusion?: number
  }
  /** Each cell's gutter in a `merge` layer's atlas, or the texels between two charts of a
   *  `simplify` layer's, up to 64. A `merge` layer with `reuseLightmapUVs: false` has no cells, so
   *  no gutter. Left out, 2 for `merge`, 4 for `simplify`. */
  atlasGutter?: number
  /** Whether a `merge` layer's cells are squares sized by their materials' largest textures rather
   *  than a grid. Not read with `reuseLightmapUVs: false`, which has no cells. @defaultValue false */
  binByTextureSize?: boolean
  /** Whether a material whose look its mesh decides — texture coordinates leaving the unit square,
   *  a vertex colour, a baked map reading a second set — bakes on that mesh's own triangles
   *  rather than on a full-frame quad; with `reuseLightmapUVs: false` every part of a `merge` layer
   *  bakes on its mesh, whatever this says. @defaultValue true */
  bakeOnMesh?: boolean
  /** Whether a `merge` layer's mesh baked on its own triangles is laid at the texture set its
   *  mesh has at its lightmap index — its first open set, as many as it has sets (1 when it holds
   *  eight) — where it has one, else at coordinates generated by `uvMethod`; a `simplify` layer's
   *  object does so where every one of its primitives has such a set, else at coordinates
   *  generated for the whole object. With `false` a `merge` layer lays all its meshes out
   *  together, once, as the generator's whole-mesh unwrap does (identical triangles of one mesh
   *  folded into one, one packing, one scaling to the unit square for `legacy`) and bakes every
   *  entry on its mesh into the one atlas, no cell, no gutter and no binning; where that unwrap
   *  fails each mesh is laid out on its own. @defaultValue true */
  reuseLightmapUVs?: boolean
  /** Whether a `simplify` layer bakes the objects that place one mesh once, from the first of
   *  them: its images and the coordinates generated for its triangles, which each other object's
   *  primitives read at their own triangles. Faster and sharper, but a material that reads its
   *  world position or per-instance data looks as the first object's. @defaultValue false */
  groupIdenticalMeshes?: boolean
  /** Whether a `simplify` layer's mesh carries its sources' vertex colours — each vertex the
   *  colour of the source triangle nearest it, blended at its projection and set back to the
   *  triangle's mean luminance —, white where no source answers; otherwise it carries none. The
   *  atlas holds the sources' colours already, so a material that draws vertex colours shows them
   *  twice. @defaultValue false */
  allowVertexColors?: boolean
  /** How a `merge` layer generates the unique texture coordinates of a mesh baked on its own
   *  triangles that has no texture set to reuse: `default`, the patch builder; `patchBuilder`,
   *  patches grown by normal-weighed distance and merged into islands; `xAtlas`, charts grown by
   *  cost and flattened conformally; `legacy`, the old chart layout of the mesh's own first
   *  texture set (the patch builder where it finds no layout); `uvAtlas`, charts cut by spectral
   *  analysis of the surface (a mesh they fail on keeps its own first set, and so does a layer
   *  laying its meshes out together: each mesh then takes its own unwrap)
   *  (`HLOD_MERGE_UV_METHODS`). @defaultValue "default" */
  uvMethod?: HlodMergeUvMethod
  /** Whether a `merge` or `simplify` layer's flattened material may draw both faces when one of
   *  its materials does. @defaultValue true */
  allowDoubleSided?: boolean
  /** The images a `merge` or `simplify` layer's atlas bakes beside the base colour; a channel not
   *  baked takes the constant roughness 0.5 or metallic 0. A `simplify` layer names the first
   *  seven, a proxy's transfer having no step for the others; a `merge` layer all: `specular`
   *  rides the metal-roughness map's red channel;
   *  `emissive` is a map of its own over its strength; `opacity` or `opacityMask` — at most one,
   *  a glTF material having one alpha — is the base image's alpha, the material drawn blended or
   *  masked; `ambientOcclusion` is glTF's occlusion map; `anisotropy` and `tangent` are one image,
   *  `KHR_materials_anisotropy`'s texture — the direction in red and green, the strength in blue
   *  —, which the runtime does not draw yet. The normal map alone by default, each map left out
   *  not baked. @defaultValue {"normal": true} */
  maps?: {
    normal?: boolean
    roughness?: boolean
    metallic?: boolean
    specular?: boolean
    emissive?: boolean
    opacity?: boolean
    opacityMask?: boolean
    ambientOcclusion?: boolean
    anisotropy?: boolean
    tangent?: boolean
  }
  /** How an `approximate` layer's atlas, or a `merge` layer's merging its materials, or a
   *  `simplify` layer's sources' flattened materials, bake a translucent source
   *  (`HLOD_TRANSLUCENCIES`): `seenThrough` over what lies behind it, or `surfaceOnly`; `true` the
   *  default, `false` `surfaceOnly`. A translucent material seen through bakes on its mesh,
   *  whatever `bakeOnMesh` says. Left out, `DEFAULT_HLOD_TRANSLUCENCY`. */
  translucency?: HlodTranslucency | boolean
  /** What an `approximate` or `simplify` layer's atlas holds where it holds no chart's value
   *  (`HLOD_EMPTY_TEXELS`): `nearestChart`, the nearest chart's values on every map, or `black`;
   *  `true` the default, `false` `black`. Left out, `DEFAULT_HLOD_EMPTY_TEXELS`. */
  emptyTexels?: HlodEmptyTexels | boolean
  /** Whether the mesh of each actor an `approximate`, `merge` or `simplify` layer builds gets a
   *  cluster DAG, its coarser levels drawn within the pixel error; `false`, one level drawn whole
   *  at every distance. `true` by default for a `merge` layer: every merged level merges every
   *  object under its cell, the same triangles at each, so a mesh drawn whole would draw no fewer
   *  at a coarser level, only in larger cells. `false` by default for an `approximate` or
   *  `simplify` layer, as the reference builds an approximated or simplified mesh. */
  clusterDag?: boolean
  /** Whether the mesh of each actor an `approximate`, `merge` or `simplify` layer builds gets a
   *  distance field (a setting of each of the reference's builders): the
   *  compiler builds it from the actor's own triangles in the world's space, at the settings of the
   *  scene's meshes (`meshBuild`'s `distanceField…`), into `distanceFields.bin`, and the suns'
   *  mesh lists of the surface atlas hold it where the actor is drawn — the shadow of the merged levels
   *  on the imprints. `true` by default for an `approximate` layer, `false` for a `merge`
   *  or `simplify` layer, as the reference's builders default it. An `instanced` layer's objects
   *  draw their own meshes, which have their own fields; a `voxel` layer builds no triangles. */
  allowDistanceField?: boolean
  /** Whether an `instanced` layer draws the objects it takes without their cluster DAG: `false`,
   *  the default, each keeps its own DAG, its source mesh placed, and the layer builds no mesh;
   *  `true`, each is drawn at the last LOD of its mesh, its fallback mesh (`lodSelection:
   *  'lowest'`), as the reference draws an instanced mesh whose cluster DAG is disallowed. The
   *  layer stays instanced: the compiler makes each source mesh's fallback once, and the layer's
   *  objects are rows of it at their matrices — nothing is copied per object or per cell — drawn
   *  whole at every distance. A skinned, morphing or simulated object, and an assembly's, keeps
   *  its own mesh. @defaultValue false */
  disallowClusterDag?: boolean
  /** How a `merge` or `simplify` layer builds the mesh of each actor it makes
   *  (`HLOD_MESH_BUILD_SETTINGS`), as the reference reads it from those layers alone: what
   *  its finest level keeps (`keptTriangles`, `trimmedError`), whether its near-collapsed
   *  triangles are dropped (`dropNearCollapsed`), how much of it stays resident while its actor is
   *  loaded (`alwaysResidentKib`, its cell's root pages), and how it keeps its shape
   *  (`shapePreservation`, `edgeLengthBound`, `holdTextureCoordinates`). A `voxel` layer's names
   *  how its cells' voxels are sampled instead — `voxelRays`, `voxelLevel`, `voxelBackUp`,
   *  `voxelSeparable`, `voxelNdf`, `voxelOpacity`, as a mesh's `meshBuild` names them. Each
   *  setting left out, the reference's default. */
  meshBuild?: HlodMeshBuildWire
  /** Which objects an `instanced` layer takes by the size of their world box: `none`; `extent`,
   *  its largest half extent at least `minExtent` metres; `area`, its surface at least `minArea`
   *  square metres; `volume`, its volume at least `minVolume` cubic metres. An object turned away
   *  enters no HLOD. @defaultValue "none" */
  sizeFilter?: HlodSizeFilter
  /** The least half extent, metres, of an `extent` filter. @defaultValue 0 */
  minExtent?: number
  /** The least surface, square metres, of an `area` filter. @defaultValue 0 */
  minArea?: number
  /** The least volume, cubic metres, of a `volume` filter. @defaultValue 0 */
  minVolume?: number
  /** Whether the actors it builds stream on a grid of their own; `false`, they are always loaded
   *  and nothing is built of them — the top of its chain, the parent it names let go —: an
   *  instanced layer's objects (their cluster DAG not disallowed) then stay loaded with the scene.
   *  @defaultValue true */
  spatiallyLoaded?: boolean
  /** The side, metres, of the cells of its grid — one per HLOD level, cell side and loading range
   *  —; a layer not spatially loaded names none. Under `hashSet`, the default, a size the main
   *  grid names for the layer (`hlodLayerGrids`) or for its level (`hlodGrids`) comes first, and
   *  none named HLOD level `i` streams on `2 << i` times the main grid's cell, as the simple form's
   *  levels, which name none there, do. Under `spatialHash`, left out, `DEFAULT_HLOD_CELL_SIZE`. */
  cellSize?: number
  /** How near, metres, the view comes to a cell of its grid before that cell loads; a layer not
   *  spatially loaded names none. Under `hashSet`, as `cellSize`: the main grid's first, `2 << i`
   *  times its range where none names it. Under `spatialHash`, left out,
   *  `DEFAULT_HLOD_LOADING_RANGE`. */
  loadingRange?: number
}

/** Named layers and the rules assigning objects to them, each name a pattern `P`: an object's
 *  mark first (`HLOD_MARK`), then the first rule that matches, then `default`. An object none
 *  names has no layer: it enters no HLOD actor, streamed and drawn in its cell, nothing standing for it
 *  beyond. Each object follows its layer's chain of parents; two chains build distinct actors in
 *  one cell, one per layer and cell. */
export interface HlodExpertOf<P> {
  /** The layers; each `parent` names the layer its cells' actors are built by. */
  layers: HlodLayer[]
  /** The rules, in order. @defaultValue [] */
  assign?: { match: HlodMatchOf<P>; layer: string }[]
  /** The layer of an object no rule matches; left out, such an object has no HLOD. */
  default?: string
}

/** The simple form: how many levels the one chain has — a list of layers, each building the actors
 *  of the cells of the layer before it on a grid twice as coarse, from `DEFAULT_HLOD_CELL_SIZE` and
 *  `DEFAULT_HLOD_LOADING_RANGE`, its last layer streamed on its grid like the others —, whether an
 *  object no mark or rule names enters it, and rules assigning objects to its layers, each name a
 *  pattern `P`. An object's mark names its layer (`HLOD_MARK`, a layer's name: `hlod0` to
 *  `hlod{levels - 1}`), else the first rule that matches it, else the first layer, `hlod0`; an
 *  object whose node's `extras` say `HLOD_INCLUDE_MARK: false` enters none, and one that says
 *  `HLOD_INSTANCE_MARK: true` stands as itself in every actor its chain builds. The compiler writes
 *  it out as the expert form of that chain (`hlod/options/simple.rs`). */
export interface HlodSimpleOf<P> {
  /** The chain's levels, HLOD 0 included, `MIN_HLOD_LEVELS` to `MAX_HLOD_LEVELS`: the first
   *  instanced, every other merged; one level is the objects themselves, instanced and streamed on
   *  the first grid; name the expert form's `spatiallyLoaded: false` for an always-loaded top.
   *  Left out, {@link DEFAULT_HLOD_LEVELS}. */
  levels?: number
  /** `'none'` leaves an object no mark or rule names out of every HLOD actor — drawn in its cell
   *  alone, nothing standing for it past that cell's range; left out, such an object enters
   *  `hlod0`. */
  default?: 'none'
  /** Rules assigning the objects they match to a layer of the chain, `hlod0` to
   *  `hlod{levels - 1}`, the first that matches winning, as the expert form's. @defaultValue [] */
  assign?: HlodExpertOf<P>['assign']
}

/** The HLOD as the compiler reads it (`resolveHlod` writes it): either form, its patterns in JSON.
 *  A job naming none builds none. */
export type HlodWire = HlodExpertOf<HlodWirePattern> | HlodSimpleOf<HlodWirePattern>
