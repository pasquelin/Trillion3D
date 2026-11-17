//! The products of the source meshes' geometry (`../products.rs`): the voxels and
//! the distance fields of the meshes, the scene's lights and the indirect light baked from it.
use super::Products;
use crate::baked_light_volume::bake::SceneInputs;
use crate::baked_light_volume::{stage_baked_light_volume, LightmapInputs};
use crate::compiler::primitive::compiled::DepthLayerScene;
use crate::distance_field::Placed;
use crate::imprint_representation::{build_mesh_imprints, ImprintInputs, PlacedImprints};
use crate::voxel::{stage_voxels, VoxelInputs, VoxelSettings};
use crate::*;

/// The voxels' file and manifest section, the meshes' distance fields and their imprints.
type MeshProducts = ((Product, Value), Vec<Placed>, Vec<PlacedImprints>);

/// The voxels of the source meshes, each sampled as its build says (`MeshBuild::voxels`): the file
/// and the manifest's section; the meshes' distance fields, built beside the textures
/// (`stages.rs`), and the imprints of those that keep some, which the HLOD cells' join once the
/// world's actors are built, and all are written together.
fn stage_mesh_products(
    inputs: &Products<'_>,
    distance: Vec<Placed>,
    progress: &(impl Fn(Value) + Sync),
) -> Result<MeshProducts> {
    let Products {
        pool,
        scene,
        directory,
        mesh_builds,
        primitives,
        voxel_seeds,
        texture_previews,
        ..
    } = *inputs;
    let DepthLayerScene {
        g, bin, mesh_map, ..
    } = *scene;
    let settings: Vec<VoxelSettings> = mesh_builds.iter().map(|build| build.voxels).collect();
    let skin_joints = crate::compiler::pages::record::deform::skin_joints(g);
    let voxel_inputs = VoxelInputs {
        g,
        bin,
        previews: texture_previews,
        mesh_map,
        primitives,
        seeds: voxel_seeds,
        settings: &settings,
        skin_joints: &skin_joints,
    };
    let voxels = pool.install(|| stage_voxels(&voxel_inputs, directory, progress))?;
    let field_settings: Vec<_> = mesh_builds
        .iter()
        .map(|build| build.distance_field)
        .collect();
    let imprint_settings: Vec<_> = mesh_builds.iter().map(|build| build.imprints).collect();
    let imprints = ImprintInputs {
        g,
        bin,
        mesh_map,
        settings: &imprint_settings,
        fields: &field_settings,
        built: &distance,
        cache: &scene.o.cache,
        cancelled: &scene.o.cancelled,
    };
    let imprints = pool.install(|| build_mesh_imprints(&imprints))?;
    Ok((voxels, distance, imprints))
}

/// The lights product, the products it adds, the lightmap's file and the lightmap's section.
type LightingStage = (Product, Vec<Product>, Option<Product>, Option<Value>);

/// The scene's lights (their product), and the indirect light baked from its geometry and them: the
/// lightmap's file and section, none for a job that asks for no bake.
fn stage_lighting(
    inputs: &Products<'_>,
    progress: &(impl Fn(Value) + Sync),
) -> Result<LightingStage> {
    let Products {
        scene,
        directory,
        image_root,
        scene_nodes,
        hidden,
        texture_previews,
        ..
    } = *inputs;
    let DepthLayerScene {
        o,
        g,
        bin,
        shown,
        placement,
        ..
    } = *scene;
    let (lights, profile_files, declared) = stage_scene_lights(
        (g, &placement.world),
        (scene_nodes, hidden),
        directory,
        image_root,
        progress,
    )?;
    let lightmap = LightmapInputs {
        options: o.lightmap_bake()?,
        scene: SceneInputs {
            g,
            bin,
            world: &placement.world,
            shown,
            previews: texture_previews,
        },
        lights: &declared,
        cancelled: &o.cancelled,
    };
    let (file, section) = stage_baked_light_volume(lightmap, directory, progress)?.unzip();
    Ok((lights, profile_files, file, section))
}

/// What the source meshes' geometry gives the manifest: the voxels, the distance fields
/// and the imprints of the meshes so far, the lights and the baked light volume.
pub(super) struct Geometry {
    pub voxel_file: Product,
    pub voxels: Value,
    pub distance: Vec<Placed>,
    pub imprints: Vec<PlacedImprints>,
    pub lights: Product,
    /// The IES profiles the lights name, one product for each distinct file.
    pub profile_files: Vec<Product>,
    pub lightmap_file: Option<Product>,
    pub baked_light_volume: Option<Value>,
}

/// The geometry's products staged, in the order of the module doc.
pub(super) fn stage_geometry(
    inputs: &Products<'_>,
    distance: Vec<Placed>,
    progress: &(impl Fn(Value) + Sync),
) -> Result<Geometry> {
    let ((voxel_file, voxels), distance, imprints) =
        stage_mesh_products(inputs, distance, progress)?;
    let (lights, profile_files, lightmap_file, baked_light_volume) =
        stage_lighting(inputs, progress)?;
    Ok(Geometry {
        voxel_file,
        voxels,
        distance,
        imprints,
        lights,
        profile_files,
        lightmap_file,
        baked_light_volume,
    })
}
