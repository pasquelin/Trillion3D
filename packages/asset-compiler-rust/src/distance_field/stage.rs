//! The distance field stage, in two steps: every compiled mesh whose build asks for a field
//! (`distanceField`, `distanceFieldScale` above 0) has its field built from the level-0 triangles
//! of the source mesh it is read from (`build_mesh_fields`), as several tiles when the mesh is long
//! enough for one field to be coarser than a tile voxel (`grid::tiles`); the fields of the HLOD cells whose
//! layer allows one (`actors.rs`) are built with the world's actors, which come after; and all are
//! written in one product, `distanceFields.bin`, which the manifest's `distanceFields` section
//! names (`write_distance_fields`). A scene whose meshes and HLOD cells build none writes neither.
use super::abi::DISTANCE_FIELD_FILE;
use super::abi::DISTANCE_FIELD_UNITS_PER_METRE;
use super::build::{build_box, KEPT_VOXEL_BYTES};
use super::encode::{encode, report, Owner, Placed};
use super::grid::{bound_voxels, tiles};
use super::ray_tree::RAY_TREE_TRIANGLE_BYTES;
use super::scene::Scene;
use super::DistanceFieldSettings;
use crate::compiler::budget::admission::{alone, run_admitted, Room};
use crate::compiler::cache::storage::store_descriptor;
use crate::compiler::cache::storage::{product, Product};
use crate::compiler::primitive::triangles::mesh_primitives;
use crate::hlod::flatten::gpu::counted;
use crate::trace::surface::mesh::Corners;
use crate::Result;
use rayon::prelude::*;
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use trillion3d_page_codec::proxy::bvh::Node;
use trillion3d_page_codec::proxy::PROXY_LEAF_TRIANGLES;

/// What the stage reads: the scene, its meshes' map, and how each source mesh's field is built
/// (its build's) — no texture: the field starts beside them (`compiler/build/stages.rs`).
pub(crate) struct DistanceFieldInputs<'a> {
    pub g: &'a Value,
    pub bin: &'a [u8],
    pub mesh_map: &'a BTreeMap<usize, usize>,
    pub settings: &'a [DistanceFieldSettings],
    /// The compilation's cancel: the fields run beside the textures and stop with them.
    pub cancelled: &'a AtomicBool,
    /// The compile's RAM budget and its pool's workers (`building_room`).
    pub ram_budget: usize,
    pub workers: usize,
}

/// The source mesh each compiled mesh is read from — the first it stands for —, by compiled mesh:
/// what a mesh's representations (its field, its cards) are built from.
pub(crate) fn source_meshes(mesh_map: &BTreeMap<usize, usize>) -> BTreeMap<usize, usize> {
    let mut source_of: BTreeMap<usize, usize> = BTreeMap::new();
    for (&source, &compiled) in mesh_map {
        source_of.entry(compiled).or_insert(source);
    }
    source_of
}

/// The compiled meshes that ask for a field, each with the source mesh it is read from.
fn asked(inputs: &DistanceFieldInputs<'_>) -> Vec<(usize, usize)> {
    (source_meshes(inputs.mesh_map).into_iter())
        .filter(|&(_, source)| {
            inputs
                .settings
                .get(source)
                .is_some_and(DistanceFieldSettings::builds)
        })
        .collect()
}

/// The meshes of most bytes the room of the meshes being built always holds together: the device
/// takes one at a time (`gpu/turn.rs`), the next keeps it fed while the last one's doubtful voxels
/// are measured on the CPU.
const LARGEST_AT_ONCE: usize = 2;
/// The share of the compile's budget that room may grow to, a worker a mesh: many small meshes are
/// read and packed side by side, and leave the textures nearly all of it.
const BUDGET_SHARE: usize = 16;

/// Bytes a triangle takes while its field is built: read (its nine floats, its tag, its
/// corners), in centimetres and in the tree's soup (nine floats each), its rank kept, the tree's
/// tag and leaf order, its two-sided flag, its share of the tree's nodes — at most two a half-full
/// leaf —, packed for the device (`gpu::PACKED_TRIANGLE_BYTES`), and in the ray tree a mesh measured
/// on the CPU builds (`RAY_TREE_TRIANGLE_BYTES`).
const TRIANGLE_BYTES: usize = 9 * 4
    + 4
    + size_of::<Corners>()
    + 2 * 9 * 4
    + size_of::<usize>()
    + 4
    + size_of::<usize>()
    + 1
    + (2 * size_of::<Node>()).div_ceil(PROXY_LEAF_TRIANGLES / 2)
    + super::gpu::PACKED_TRIANGLE_BYTES
    + RAY_TREE_TRIANGLE_BYTES;

/// The triangles of mesh `mesh` of `g`: each primitive's corners — its indices, or its vertices
/// when it has none — as its mode draws them, a strip's or a fan's two fewer than its corners, a
/// list's a third of them, none for points and lines.
fn triangle_count(g: &Value, mesh: usize) -> Result<usize> {
    let count = |id: Option<&Value>| {
        (id.and_then(Value::as_u64))
            .and_then(|id| g.pointer(&format!("/accessors/{id}/count")))
            .and_then(Value::as_u64)
            .unwrap_or(0) as usize
    };
    Ok(mesh_primitives(g, mesh)?
        .map(|(_, primitive)| {
            let corners = match primitive.get("indices") {
                Some(indices) => count(Some(indices)),
                None => count(primitive.pointer("/attributes/POSITION")),
            };
            match primitive.get("mode").and_then(Value::as_u64).unwrap_or(4) {
                4 => corners / 3,
                5 | 6 => corners.saturating_sub(2),
                _ => 0,
            }
        })
        .sum())
}

/// The box of mesh `mesh` of `g` in the field's unit, from its primitives' `POSITION` bounds, which
/// glTF requires; none when one lacks them.
fn mesh_bounds(g: &Value, mesh: usize) -> Result<Option<([f64; 3], [f64; 3])>> {
    let (mut low, mut high) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
    for (_, primitive) in mesh_primitives(g, mesh)? {
        let accessor = (primitive
            .pointer("/attributes/POSITION")
            .and_then(Value::as_u64))
        .and_then(|id| g.pointer(&format!("/accessors/{id}")));
        let corner = |name: &str| -> Option<[f64; 3]> {
            let values = accessor?.get(name)?.as_array()?;
            let at = |k: usize| values.get(k).and_then(Value::as_f64);
            Some([at(0)?, at(1)?, at(2)?].map(|v| v * DISTANCE_FIELD_UNITS_PER_METRE))
        };
        let (Some(min), Some(max)) = (corner("min"), corner("max")) else {
            return Ok(None);
        };
        for k in 0..3 {
            (low[k], high[k]) = (low[k].min(min[k]), high[k].max(max[k]));
        }
    }
    Ok(low[0].is_finite().then_some((low, high)))
}

/// What a mesh's field holds at most.
struct Held {
    /// Once built: each voxel its mips could hold (`grid::bound_voxels`, summed over its tiles).
    kept: usize,
    /// While it is built: its triangles as they are read, copied and packed (`TRIANGLE_BYTES`) and
    /// its largest tile's voxels measured — a tiled mesh's tiles are built one after another.
    building: usize,
    /// On the device while its voxels are measured, in the host's memory on a device that shares
    /// it: its batches and its packed tree.
    on_device: usize,
}

/// What the field of source mesh `source` of `inputs` holds.
fn held(inputs: &DistanceFieldInputs<'_>, source: usize) -> Result<Held> {
    let settings = &inputs.settings[source];
    let per_tile: Vec<usize> = match mesh_bounds(inputs.g, source)? {
        Some((low, high)) => (tiles(low, high, settings).iter())
            .map(|(low, high, tile)| bound_voxels(Some((*low, *high)), tile))
            .collect(),
        None => vec![bound_voxels(None, settings)],
    };
    let voxels = per_tile.iter().fold(0usize, |a, &v| a.saturating_add(v));
    let largest = per_tile.iter().copied().max().unwrap_or(0);
    let triangles = triangle_count(inputs.g, source)?;
    let tree = triangles.saturating_mul(super::gpu::PACKED_TRIANGLE_BYTES);
    Ok(Held {
        kept: voxels.saturating_mul(KEPT_VOXEL_BYTES),
        building: (triangles.saturating_mul(TRIANGLE_BYTES))
            .saturating_add(largest.saturating_mul(super::gpu::VOXEL_BYTES)),
        on_device: super::gpu::batch_bytes(largest).saturating_add(tree),
    })
}

/// The room the meshes of `building` bytes share: the `LARGEST_AT_ONCE` of most bytes, or as many
/// as there are workers where those fit in a share of the budget (`BUDGET_SHARE`).
fn building_room(building: &[usize], ram_budget: usize, workers: usize) -> usize {
    let mut most_first = building.to_vec();
    most_first.sort_unstable_by(|a, b| b.cmp(a));
    let largest = |meshes| (most_first.iter().take(meshes).copied()).fold(0, usize::saturating_add);
    largest(LARGEST_AT_ONCE).max(largest(workers).min(ram_budget / BUDGET_SHARE))
}

/// What building the fields of a scene takes, made once before they start.
pub(crate) struct FieldPlan {
    /// The compiled meshes that ask for a field, each with its source mesh (`asked`).
    asked: Vec<(usize, usize)>,
    /// What each holds while it is built, and the room they share (`building_room`).
    building: Vec<usize>,
    room: usize,
    /// What building them holds at most beside the textures, which run with them
    /// (`compiler/build/stages.rs`): every field built, the room of those being built, and what one
    /// mesh holds on the device, the most of any mesh. Nothing when no mesh asks for a field.
    pub working_bytes: usize,
}

/// The plan of the fields of `inputs`.
pub(crate) fn plan_mesh_fields(inputs: &DistanceFieldInputs<'_>) -> Result<FieldPlan> {
    let asked = asked(inputs);
    let held = (asked.iter())
        .map(|&(_, source)| held(inputs, source))
        .collect::<Result<Vec<_>>>()?;
    let kept = (held.iter().map(|mesh| mesh.kept)).fold(0, usize::saturating_add);
    let on_device = held.iter().map(|mesh| mesh.on_device).max().unwrap_or(0);
    let building: Vec<usize> = held.into_iter().map(|mesh| mesh.building).collect();
    let room = building_room(&building, inputs.ram_budget, inputs.workers);
    Ok(FieldPlan {
        asked,
        building,
        room,
        working_bytes: kept.saturating_add(room).saturating_add(counted(on_device)),
    })
}

/// The field of every compiled mesh that asks for one — its tiles, in order, when it is long
/// (`grid::tiles`), each a field of its own naming the same mesh —, in the order of the meshes.
pub(crate) fn build_mesh_fields(
    inputs: &DistanceFieldInputs<'_>,
    plan: &FieldPlan,
) -> Result<Vec<Placed>> {
    let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::DistanceFields);
    let (built, _) = run_admitted(
        &alone(plan.asked.len()),
        (Room::Fixed(plan.room), None),
        |at, _| plan.building[at],
        |at, _| {
            let (compiled, source) = plan.asked[at];
            let read = (inputs.g, inputs.bin);
            let two_sided = inputs.settings[source].as_if_two_sided;
            let Some(scene) = Scene::read(read, source, (two_sided, false))? else {
                return Ok(Vec::new());
            };
            (tiles(scene.low, scene.high, &inputs.settings[source]).iter())
                .map(|(low, high, settings)| {
                    Ok(Placed {
                        owner: Owner::Mesh(compiled as u32),
                        field: build_box(&scene, *low, *high, settings, inputs.cancelled)?,
                    })
                })
                .collect::<Result<Vec<Placed>>>()
        },
    )?;
    Ok(built.into_iter().flatten().collect())
}

/// Writes `fields` as `distanceFields.bin` in `directory`, each mip's data an object of the cache
/// `o` (`store_descriptor`); returns its product and the manifest's `distanceFields` section,
/// which names those objects, none when there is no field.
pub(crate) fn write_distance_fields(
    fields: &[Placed],
    directory: &Path,
    o: &crate::Options,
    progress: &(impl Fn(Value) + Sync),
) -> Result<Option<(Product, Value)>> {
    if fields.is_empty() {
        return Ok(None);
    }
    let _t = crate::support::perf::Timer::new(crate::support::perf::Phase::DistanceFields);
    let (bytes, mips) = encode(fields);
    let written = product(directory, DISTANCE_FIELD_FILE, &bytes)?;
    let objects = (mips.par_iter())
        .map(|data| Ok(store_descriptor(o, data)?.0))
        .collect::<Result<Vec<_>>>()?;
    let section = report(fields, bytes.len(), objects);
    let on_cpu: Vec<&str> = (fields.iter())
        .filter_map(|placed| placed.field.on_cpu.as_deref())
        .collect();
    progress(json!({"phase":"distanceFields","completed":1,"total":1,
        "meshes":fields.len(),"bricks":section["bricks"],
        "onCpu":on_cpu.len(),"onCpuReason":on_cpu.first(),
        "remeasured":fields.iter().map(|placed| placed.field.remeasured).sum::<usize>()}));
    Ok(Some((written, section)))
}

#[cfg(test)]
mod tests;
