import {
  HLOD_SHAPE_PRESERVATIONS,
  HLOD_SHAPE_RULES,
  MAX_VOXEL_RAYS,
  MESH_BUILD_OBJECTS,
  MESH_BUILD_RULES as rules,
  type MeshBuildSettingsWire,
  VOXEL_RAY_PACKET,
} from '../contracts/compilerAbi.ts'
import {
  DISPLACEMENT_BAKE_RULES as bake,
  DISPLACEMENT_MAP_KEYS,
  MAX_DISPLACEMENT_MAP_SIZE,
} from '../contracts/displacementBakeAbi.ts'
import {
  DEFAULT_NORMAL_PRECISION,
  DEFAULT_TANGENT_PRECISION,
  MAX_NORMAL_PRECISION,
  MAX_POSITION_PRECISION,
  MAX_TANGENT_PRECISION,
  MIN_POSITION_PRECISION,
} from '../page/format.ts'
import { int, num, ruleSchema, sceneAndRules } from './schemaParts.ts'
import type { JsonSchemaProperty } from './types.ts'

/** What the build keeps of the source and how it rebuilds normals, tangents and skinned welds. */
const SOURCE_SETTINGS = /* @__PURE__ */ (() =>
  ({
    storedTangents: ruleSchema(
      rules.storedTangents,
      `Whether the pages store the build's tangents — the source's glTF TANGENT unless the build rebuilds them (recomputeNormals, recomputeTangents) or the source has none —, which the shading takes in place of the frame it rebuilds from the triangle (default ${rules.storedTangents.default}).`,
    ),
    keptTriangles: ruleSchema(
      rules.keptTriangles,
      `The share of the source's triangles the finest level may hold: under 1, the finest detail is cut away once the DAG is built, down to the coarsest cut holding more than that share (default ${rules.keptTriangles.default}).`,
    ),
    trimmedError: ruleSchema(
      rules.trimmedError,
      `The error the finest level must reach, in percent of the mesh's size (the square root of the smaller of twice its area and a quarter of its box's surface): above 0, the finest detail is cut away down to the coarsest cut whose error is under it (default ${rules.trimmedError.default}).`,
    ),
    dropNearCollapsed: ruleSchema(
      rules.dropNearCollapsed,
      `Whether a triangle two of whose corners lie within 200 nanometres of each other on every axis is dropped before the build; false drops only one two of whose corners are one point (default ${rules.dropNearCollapsed.default}).`,
    ),
    alwaysResidentKib: ruleSchema(
      rules.alwaysResidentKib,
      `How much of the mesh stays resident whatever the view, in KiB: its root pages, 32 KiB each, hold at least that much of its coarsest clusters, pinned in the geometry pool; 0 keeps one root page, the least (default ${rules.alwaysResidentKib.default}).`,
    ),
    recomputeNormals: ruleSchema(
      rules.recomputeNormals,
      `Whether the build rebuilds every normal from the triangles, two triangles sharing an edge smoothed together, the source's normals dropped, and every stored tangent with them; false keeps the source's, rebuilding only a normal that is nothing. A source without normals gets the rebuilt ones; a skinned mesh keeps its source's frames either way (default ${rules.recomputeNormals.default}).`,
    ),
    recomputeTangents: ruleSchema(
      rules.recomputeTangents,
      `Whether the build rebuilds every stored tangent; false keeps the source's when it keeps its normals too. Read only when the pages store tangents (default ${rules.recomputeTangents.default}).`,
    ),
    useMikkTSpace: ruleSchema(
      rules.useMikkTSpace,
      `Whether the tangents the build rebuilds are MikkTSpace's; false sums each vertex's triangles' tangents (default ${rules.useMikkTSpace.default}).`,
    ),
    computeWeightedNormals: ruleSchema(
      rules.computeWeightedNormals,
      `Whether the normals the build rebuilds weigh each triangle by its area times its angle at the vertex; false weighs them alike (default ${rules.computeWeightedNormals.default}).`,
    ),
    skinnedWeldPosition: ruleSchema(
      rules.skinnedWeldPosition,
      `How far, in metres on every axis, two corners of a skinned mesh may lie apart and be welded into one vertex (default ${rules.skinnedWeldPosition.default}).`,
    ),
    skinnedWeldNormal: ruleSchema(
      rules.skinnedWeldNormal,
      `How far, on every axis, two unit normals, tangents or bitangents of a skinned mesh may differ and their corners be welded into one vertex (default ${rules.skinnedWeldNormal.default}).`,
    ),
    skinnedWeldTexture: ruleSchema(
      rules.skinnedWeldTexture,
      `How far two texture coordinates of a skinned mesh may differ and their corners be welded into one vertex (default ${rules.skinnedWeldTexture.default}).`,
    ),
  }) satisfies Partial<Record<keyof MeshBuildSettingsWire, JsonSchemaProperty>>)()

/** How voxels are sampled and whether the mesh's assembly is built. */
const VOXEL_AND_ASSEMBLY_SETTINGS = /* @__PURE__ */ (() =>
  ({
    voxelRays: ruleSchema(
      rules.voxelRays,
      `How many rays are cast across each voxel of a voxelized mesh to sample its surface: at most ${MAX_VOXEL_RAYS}, a count past 1 rounded up to a multiple of ${VOXEL_RAY_PACKET}; 0 or 1 casts one ray, a voxel then covered whole or not at all and no coverage handed over to its neighbours (default ${rules.voxelRays.default}).`,
    ),
    voxelLevel: ruleSchema(
      rules.voxelLevel,
      `The level of the mesh's DAG from which every group is voxels, whatever its triangles' error: 0 leaves a group voxels only where they are finer than its triangles; from 1, every group of that level or above is voxels (default ${rules.voxelLevel.default}).`,
    ),
    // Any finite number: the schema bounds nothing, as the rule (`ANY_NUMBER`) does not.
    voxelBackUp: ruleSchema(
      rules.voxelBackUp,
      `How far back, in voxel sides, each ray of a voxel starts before it: a ray whose nearest hit lies in that stretch counts neither as a hit nor as a miss. Not read with voxelSeparable (default ${rules.voxelBackUp.default}).`,
    ),
    voxelSeparable: ruleSchema(
      rules.voxelSeparable,
      `Whether the rays of a voxel run along its three axes alone, each through one face and a hit counting only within the voxel's depth, the voxel covered whole where every ray along an axis hits and a ray through its centre does; false casts rays in every direction (default ${rules.voxelSeparable.default}).`,
    ),
    voxelNdf: ruleSchema(
      rules.voxelNdf,
      `Whether a voxel fits an isotropic distribution to the normals its rays hit — its normal the fit's axis, its record keeping the ratio of the fit's two widths, the shading roughening with the length of their mean —; false keeps the direction of their mean alone and no ratio (default ${rules.voxelNdf.default}).`,
    ),
    voxelOpacity: ruleSchema(
      rules.voxelOpacity,
      `Whether the coverage stays with its voxels, none handed over to the neighbours of a voxel dropped and every voxel a ray hit kept; false hands the coverage over until no more voxels are left than it sums to. The voxel record holds no opacity (default ${rules.voxelOpacity.default}).`,
    ),
    allowMeshAssemblies: ruleSchema(
      rules.allowMeshAssemblies,
      `Whether the assembly the mesh's glTF extras.assembly names is built: parts (meshes by their rank, each with an optional materialRemap, a glTF material for each of its primitives) and nodes (a part and a glTF node's matrix, or translation, rotation and scale each); each node of the assembly is then a node of the scene under every node that places the mesh, carrying its part's mesh, whose pages are written once however many nodes name it. False draws the mesh's own triangles alone and the import report counts the assembly (default ${rules.allowMeshAssemblies.default}).`,
    ),
  }) satisfies Partial<Record<keyof MeshBuildSettingsWire, JsonSchemaProperty>>)()

/** The mesh's distance field and its imprints. */
const DISTANCE_FIELD_AND_IMPRINT_SETTINGS = /* @__PURE__ */ (() =>
  ({
    distanceField: ruleSchema(
      rules.distanceField,
      `Whether the mesh's signed distance field is built, in bricks of voxels around its surface, for the field-sky occlusion of the sky light and the software ray tracing; false builds none, and with it the sun's field shadow of the mesh (default ${rules.distanceField.default}).`,
    ),
    distanceFieldScale: ruleSchema(
      rules.distanceFieldScale,
      `The mesh's distance field resolution scale: the voxels a unit of its size holds are the density times this scale; 0 builds no field for the mesh, a scale above 1 lets it reach the full maximum resolution where one at most 1 reaches its half (default ${rules.distanceFieldScale.default}).`,
    ),
    distanceFieldTwoSided: ruleSchema(
      rules.distanceFieldTwoSided,
      `Whether the distance field is built as if every triangle were two-sided, so that no back face makes a voxel inside the mesh; the mesh's double-sided materials are two-sided either way (default ${rules.distanceFieldTwoSided.default}).`,
    ),
    distanceFieldDensity: ruleSchema(
      rules.distanceFieldDensity,
      `The voxels a centimetre of a mesh of distance field scale 1 holds, any finite number (the field's bricks are rounded and held between 1 and what the maximum resolution allows); changing it rebuilds every field (default ${rules.distanceFieldDensity.default}).`,
    ),
    distanceFieldMaxResolution: ruleSchema(
      rules.distanceFieldMaxResolution,
      `The most voxels along one axis a mesh's distance field holds; a mesh of scale 1 or less holds half of it (default ${rules.distanceFieldMaxResolution.default}).`,
    ),
    distanceFieldMaxCellRadius: ruleSchema(
      rules.distanceFieldMaxCellRadius,
      `The largest bounding radius of an HLOD cell that gets a distance field, in centimetres: raised as much as the runtime's meshFieldMaxObjectRadius (default ${rules.distanceFieldMaxCellRadius.default}).`,
    ),
    maxMeshImprints: ruleSchema(
      rules.maxMeshImprints,
      `The most imprints the compiler keeps for the mesh: boxes, each looking at the mesh along one of the six axis directions, that cover its surface and that a surface atlas captures the mesh into. More imprints cover the surface better and cost more to capture and to light; 0 builds none (default ${rules.maxMeshImprints.default}).`,
    ),
    meshImprintMinDensity: ruleSchema(
      rules.meshImprintMinDensity,
      `How much of its box's face the surfaces an imprint covers must fill for the imprint to be kept, from 0 to 1; changing it rebuilds every mesh's imprints (default ${rules.meshImprintMinDensity.default}).`,
    ),
    meshImprintNormalThreshold: ruleSchema(
      rules.meshImprintNormalThreshold,
      `How squarely a surface must face an imprint's direction to be covered by it, the cosine of the angle between them, from 0 to 1; changing it rebuilds every mesh's imprints (default ${rules.meshImprintNormalThreshold.default}).`,
    ),
  }) satisfies Partial<Record<keyof MeshBuildSettingsWire, JsonSchemaProperty>>)()

/** The height maps baked into the mesh and the precisions of its pages. */
const DISPLACEMENT_AND_PRECISION_SETTINGS = /* @__PURE__ */ (() =>
  ({
    displacementMaps: {
      type: 'array',
      description: `The height maps baked into the mesh's triangles before its clusters are built: the mesh is tessellated, each vertex moved along its normal by the height of the first map, the triangles split where the displacement strays from what their corners' interpolate, to the error trimmedError holds the build to. Nothing is baked unless the mesh names a map AND a trimmedError above 0 and has one triangle primitive; a mesh that deforms is left as it is. [] bakes nothing (default []).`,
      items: {
        type: 'object',
        description: `One height map: ${DISPLACEMENT_MAP_KEYS.join(', ')}.`,
        properties: {
          texture: {
            type: 'object',
            description: `A glTF textureInfo, {"index": n}, of an image whose first channel holds the height: 8 or 16 bits a channel, or floats, at most ${MAX_DISPLACEMENT_MAP_SIZE} texels a side (a larger map displaces nothing), wrapped or clamped by its sampler. No other field: the set the map is read at is displacementUvChannel's alone.`,
            properties: { index: int('The index of the glTF texture.', 0) },
            required: ['index'],
          },
          magnitude: num(
            'How far the height 1 lies from the height center along the normal, in the units of the scene; 0 displaces nothing (default 0).',
          ),
          center: num('The height that stays on the surface (default 0).'),
        },
        required: ['texture'],
      },
    },
    displacementUvChannel: ruleSchema(
      bake.displacementUvChannel,
      `The set of texture coordinates the height maps are read at; a mesh without that set reads (0, 0) everywhere (default ${bake.displacementUvChannel.default}).`,
    ),
    displacementEdgeSplit: ruleSchema(
      bake.displacementEdgeSplit,
      `How the tessellation shares the vertex it adds on an edge: seams, one for the triangles on both sides unless a material or a texture coordinate differs across the edge, where each side has its own; always-duplicate, one a side whatever the edge (default ${bake.displacementEdgeSplit.default}).`,
    ),
    positionPrecision: int(
      `The position grid of the mesh's pages: every position sits on cells of 2^-n centimetre. Left out, the precision follows the mesh's density — seven less the mean base-2 logarithm of the half-diagonal, in centimetres, of its finest clusters' boxes, never finer than a sixteenth of a centimetre — and falls as far as the widest cluster needs to fit 2^21 cells an axis.`,
      MIN_POSITION_PRECISION,
      MAX_POSITION_PRECISION,
    ),
    normalPrecision: int(
      `The bits an axis of the pages' octahedral normals (default ${DEFAULT_NORMAL_PRECISION}).`,
      1,
      MAX_NORMAL_PRECISION,
    ),
    tangentPrecision: int(
      `The bits of the angle of the stored tangents, their bitangent's sign one more (default ${DEFAULT_TANGENT_PRECISION}). Read only when the pages store tangents.`,
      0,
      MAX_TANGENT_PRECISION,
    ),
  }) satisfies Partial<Record<keyof MeshBuildSettingsWire, JsonSchemaProperty>>)()

/** The settings of one source of `meshBuild` (`meshBuildOptions.ts`): the scene's or a rule's. Each
 *  one's kind and bounds are its rule's (`MESH_BUILD_RULES`); the page format's bounds are the
 *  precisions'. */
const meshBuildSettings: Record<keyof MeshBuildSettingsWire, JsonSchemaProperty> =
  /* @__PURE__ */ (() => ({
    ...SOURCE_SETTINGS,
    ...VOXEL_AND_ASSEMBLY_SETTINGS,
    ...DISTANCE_FIELD_AND_IMPRINT_SETTINGS,
    ...DISPLACEMENT_AND_PRECISION_SETTINGS,
  }))()

/** A layer's `meshBuild`: a `merge` or `simplify` layer's (`HLOD_MESH_BUILD_SETTINGS`), a mesh's
 *  own build settings but its tangents, and its shape's (`HLOD_SHAPE_RULES`); a `voxel` layer's,
 *  the six voxel settings alone. */
export const hlodMeshBuild: JsonSchemaProperty = /* @__PURE__ */ (() => {
  const shape = HLOD_SHAPE_RULES
  return {
    type: 'object',
    description:
      "How a merge or simplify layer builds the mesh of each actor it makes (an approximate layer's actors are built at every default): each setting its default when left out. alwaysResidentKib is what the actor's HLOD cell keeps resident while the actor is loaded. A voxel layer names only the six voxel settings (voxelRays, voxelLevel, voxelBackUp, voxelSeparable, voxelNdf, voxelOpacity), how its cells' voxels are sampled (voxelLevel changes nothing there: every level of a cell is voxels); a merge or simplify layer names none of them.",
    properties: {
      keptTriangles: meshBuildSettings.keptTriangles,
      trimmedError: meshBuildSettings.trimmedError,
      dropNearCollapsed: meshBuildSettings.dropNearCollapsed,
      alwaysResidentKib: meshBuildSettings.alwaysResidentKib,
      shapePreservation: ruleSchema(
        shape.shapePreservation,
        `What the mesh keeps of its shape as its DAG is built: ${HLOD_SHAPE_PRESERVATIONS[0]}, or ${HLOD_SHAPE_PRESERVATIONS[1]}, its simplification keeping the area its border loses; voxels far away are a voxel layer's (default ${shape.shapePreservation.default}).`,
      ),
      edgeLengthBound: ruleSchema(
        shape.edgeLengthBound,
        `A collapse costs at least the square of each edge it makes over this bound, in units where the group's mean triangle is a quarter to a half of a unit across, so no long sliver appears; 0 bounds nothing (default ${shape.edgeLengthBound.default}).`,
      ),
      holdTextureCoordinates: ruleSchema(
        shape.holdTextureCoordinates,
        `Whether texture coordinates are taken from the vertices a collapse keeps instead of solved, counting nothing in the error, for texture sets holding values that do not blend (default ${shape.holdTextureCoordinates.default}).`,
      ),
      voxelRays: meshBuildSettings.voxelRays,
      voxelLevel: meshBuildSettings.voxelLevel,
      voxelBackUp: meshBuildSettings.voxelBackUp,
      voxelSeparable: meshBuildSettings.voxelSeparable,
      voxelNdf: meshBuildSettings.voxelNdf,
      voxelOpacity: meshBuildSettings.voxelOpacity,
    },
  }
})()

/** The `meshBuild` option (`meshBuildOptions.ts`, `resolveMeshBuild`). */
export const meshBuild: JsonSchemaProperty = /* @__PURE__ */ (() => ({
  type: 'object',
  description: `How each mesh is built: the settings for every mesh, and ${MESH_BUILD_OBJECTS}, rules setting them for the meshes of the objects a match names. For each setting of a mesh the first that names it wins: the first rule matching one of its objects, the scene's setting, the mesh's own glTF extras under the setting's name, the default.`,
  properties: sceneAndRules(meshBuildSettings, MESH_BUILD_OBJECTS, 'their meshes'),
}))()
