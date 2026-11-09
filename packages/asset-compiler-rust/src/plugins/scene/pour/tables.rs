//! Pouring an already converted model into the scene under construction.
//!
//! A model a scene places (a Unity scene's, a world's actor) is read by the driver of its format
//! and yields a complete glTF. Pouring it here is copying its tables while shifting each
//! rank, once per model: later instances reuse the same meshes. No vertex is retouched, no
//! image is re-encoded; the files the model names are already named from the served directory
//! (`pour`).
use super::retarget::{shift_at, shift_list_at};
use super::*;
use crate::compiler::plan::{for_each_view_ref, remap_view_refs};
use crate::compiler::source::assembly::ASSEMBLY_EXTRA;
use crate::compiler::source::primitive_modes::mesh_drawn_triangles;
use crate::compiler::validate::values;
use crate::displace::abi::{
    DISPLACEMENT_MAPS_SETTING, DISPLACEMENT_MAP_KEYS, DISPLACEMENT_TEXTURE_KEYS,
};
use crate::support::json::as_usize;
use crate::{DISPLACEMENT_EXTRA, DISPLACEMENT_KEYS};
use std::collections::{BTreeMap, BTreeSet};

/// Moves the model's tables into the scene, out of `gltf`: no driver reads them again, where a copy
/// would double them for the pour; `gltf` keeps its nodes, skins, clips, scenes and root
/// extensions. Yields the scene rank of each model mesh, then of each model accessor; refused,
/// naming the row, when a row names one its model does not hold — compiling the model alone
/// refuses it, where a shift would drop the rank —, but for a texture's image or sampler and a
/// material's texture, which compiling it alone reads as none: their key is dropped
/// (`Rule::lenient`).
pub(super) fn merge(
    gltf: &mut Value,
    cited: Cited<'_>,
    scene: &mut SceneTables,
) -> std::result::Result<(Vec<usize>, Vec<usize>), String> {
    // The views a row cites are copied (`cited`): the model's own leave it.
    taken(gltf, "bufferViews");
    let views = merge_views(cited, scene);
    let [accessors, images] = VIEWED.map(|viewed| on_views(gltf, viewed, &views));
    let accessors = appended(accessors?, &mut scene.accessors);
    let images = appended(images?, &mut scene.images);
    let samplers = appended(taken(gltf, "samplers"), &mut scene.samplers);
    scene.share_samplers(&samplers);
    let rules = [
        Rule::key("source", &images).lenient(),
        Rule::key("sampler", &samplers).lenient(),
    ];
    let textures = merged(
        taken(gltf, "textures"),
        (&mut scene.textures, "textures"),
        &rules,
    )?;
    let rules = [Rule::suffix("Texture", &textures).lenient()];
    let materials = merged(
        taken(gltf, "materials"),
        (&mut scene.materials, "materials"),
        &rules,
    )?;
    // A displaced material names its height map under its extras, by the textures' rank.
    let [index] = DISPLACEMENT_TEXTURE_KEYS;
    let height = format!(
        "/extras/{DISPLACEMENT_EXTRA}/{}/{index}",
        DISPLACEMENT_KEYS[0]
    );
    for (row, material) in materials.iter().enumerate() {
        if !shift_at(&mut scene.materials[*material], &height, &textures) {
            return Err(lacks("materials")(row));
        }
    }
    let meshes = taken(gltf, "meshes");
    let meshes = merge_meshes(meshes, &accessors, (&materials, &textures), scene)?;
    Ok((meshes, accessors))
}

/// The rows of table `name` of `gltf`, moved out of it.
fn taken(gltf: &mut Value, name: &str) -> Vec<Value> {
    match gltf.as_object_mut().and_then(|g| g.remove(name)) {
        Some(Value::Array(rows)) => rows,
        _ => Vec::new(),
    }
}

/// The refusal of row `row` of model table `table` naming a row its model does not hold.
pub(crate) fn lacks(table: &str) -> impl Fn(usize) -> String + '_ {
    move |row| format!("{table}[{row}] names a row its model does not hold")
}

/// The rank a map gives a row it leaves out: it names nothing in the scene, so a reference to it
/// is removed (`retarget`), never sent to another row.
pub(crate) const UNMAPPED: usize = usize::MAX;

/// The scene rank `map` gives the rank `value` holds; none past the map or for a row it leaves out.
pub(crate) fn index(value: &Value, map: &[usize]) -> Option<usize> {
    map.get(as_usize(value)?)
        .copied()
        .filter(|rank| *rank != UNMAPPED)
}

/// The tables whose rows name views, each with the label a refusal names its view by.
const VIEWED: [(&str, &str); 2] = [
    ("accessors", "accessor.bufferView"),
    ("images", "image.bufferView"),
];

/// One view cited: its rank, its bytes in the model's binary, its target and its stride.
type Span<'b> = (usize, &'b [u8], Option<u32>, Option<Value>);

/// The views a model's accessors and images cite, each its rank, its bytes in the model's binary,
/// its target and stride, and what copying them into the scene's binary takes, each view padded to
/// four bytes there first (`append_view`).
pub(super) struct Cited<'b> {
    spans: Vec<Span<'b>>,
    pub(super) bytes: usize,
}

/// The views the accessors and images of `gltf` cite (`Cited`), where the plan reads them
/// (`for_each_view_ref`, a sparse accessor's own among them), their bytes in `bin`
/// (`decoded_document`: every view on it), copied after the scene binary's `end`: one none cites —
/// the compressed bytes a decoding left — is never copied. Refused, naming the row or the view,
/// when one names a view by no index, or a view it cites is none of the binary, or a table is no
/// array, as compiling the model alone refuses it.
pub(super) fn cited<'b>(
    gltf: &Value,
    (bin, end): (&'b [u8], usize),
) -> std::result::Result<Cited<'b>, String> {
    let mut cited = BTreeSet::new();
    for (table, label) in VIEWED {
        for (row, entry) in values(gltf, table)
            .map_err(|e| e.message)?
            .iter()
            .enumerate()
        {
            let cite = |view| {
                cited.insert(view);
            };
            for_each_view_ref(entry, label, cite).map_err(|_| lacks(table)(row))?;
        }
    }
    let views = values(gltf, "bufferViews").map_err(|e| e.message)?;
    let (mut spans, mut at) = (Vec::with_capacity(cited.len()), end);
    for rank in cited {
        let view = views.get(rank).unwrap_or(&Value::Null);
        let offset = view.get("byteOffset").map_or(Some(0), as_usize);
        let span = offset.zip(as_usize(&view["byteLength"]));
        let held = span.and_then(|(offset, length)| bin.get(offset..offset.checked_add(length)?));
        let held = held.ok_or_else(|| format!("bufferViews[{rank}] is no view of its binary"))?;
        at = (at.saturating_add(crate::shared_math::pad_to_4(at))).saturating_add(held.len());
        let target = view["target"].as_u64().map(|value| value as u32);
        spans.push((rank, held, target, view.get("byteStride").cloned()));
    }
    let bytes = at - end;
    Ok(Cited { spans, bytes })
}

/// The scene view of each model view `cited` holds, its bytes copied into the scene's binary.
fn merge_views(cited: Cited<'_>, scene: &mut SceneTables) -> BTreeMap<usize, usize> {
    scene.bin.bytes.reserve(cited.bytes);
    let mut map = BTreeMap::new();
    for (rank, bytes, target, stride) in cited.spans {
        let id = scene.bin.view(bytes, target);
        if let Some(stride) = stride {
            scene.bin.views[id]["byteStride"] = stride;
        }
        map.insert(rank, id);
    }
    map
}

/// The rows of table `table` of `gltf` (`VIEWED`), moved out of it, each naming its views' scene
/// ranks (`views`, as the plan renames them: `remap_view_refs`).
fn on_views(
    gltf: &mut Value,
    (table, label): (&'static str, &'static str),
    views: &BTreeMap<usize, usize>,
) -> std::result::Result<Vec<Value>, String> {
    let mut rows = taken(gltf, table);
    for (row, entry) in rows.iter_mut().enumerate() {
        remap_view_refs(entry, label, views).map_err(|_| lacks(table)(row))?;
    }
    Ok(rows)
}

/// `merge_entries` for `rows`, rows of model table `table`, after `dest`'s; refused, naming the
/// row, when one names a row its model lacks (`lacks`).
pub(crate) fn merged(
    rows: impl IntoIterator<Item = Value>,
    (dest, table): (&mut Vec<Value>, &str),
    rules: &[Rule<'_>],
) -> std::result::Result<Vec<usize>, String> {
    merge_entries(rows, dest, rules).map_err(lacks(table))
}

/// Appends `rows`, rows of a model table naming no other (its views already renamed: `on_views`),
/// after `dest`'s; yields the scene rank of each.
fn appended(rows: Vec<Value>, dest: &mut Vec<Value>) -> Vec<usize> {
    let start = dest.len();
    dest.extend(rows);
    (start..dest.len()).collect()
}

/// The scene rank of each row a model table poured, or the first row naming a row its model does
/// not hold (`retarget`), the pour refused.
pub(crate) type Merged = std::result::Result<Vec<usize>, usize>;

/// Appends `entries`, rows of a model table, after `dest`'s, each shifted by `rules`; yields the
/// scene rank of each (`Merged`), or stops at the first row naming a row its model lacks.
pub(crate) fn merge_entries(
    entries: impl IntoIterator<Item = Value>,
    dest: &mut Vec<Value>,
    rules: &[Rule<'_>],
) -> Merged {
    let mut ranks = Vec::new();
    for (row, mut entry) in entries.into_iter().enumerate() {
        if !retarget(&mut entry, rules) {
            return Err(row);
        }
        dest.push(entry);
        ranks.push(dest.len() - 1);
    }
    Ok(ranks)
}

/// Model meshes `meshes`, and the triangle count of each, their scene ranks yielded. A primitive's
/// accessor ranks are its attributes, its indices and those of each morph target; its material
/// comes from the other table, the textures its extras name from theirs (`shift_own`).
fn merge_meshes(
    meshes: Vec<Value>,
    accessors: &[usize],
    (materials, textures): (&[usize], &[usize]),
    scene: &mut SceneTables,
) -> std::result::Result<Vec<usize>, String> {
    let rules = [
        Rule::members("attributes", accessors),
        Rule::members("targets", accessors),
        Rule::key("indices", accessors),
        Rule::key("material", materials),
    ];
    let map = merged(meshes, (&mut scene.meshes, "meshes"), &rules)?;
    for mesh in &map {
        let triangles = mesh_drawn_triangles(&scene.meshes[*mesh], &scene.accessors);
        scene.mesh_triangles.push(triangles.map_err(|e| e.message)?);
    }
    shift_own(&map, (materials, textures), scene)?;
    Ok(map)
}

/// What a mesh's extras name of its own model, by rank, shifted once every mesh of the model is
/// poured: an assembly's parts, their meshes and materials, and each height map its build
/// displaces it by (`displacementMaps`), its texture.
fn shift_own(
    meshes: &[usize],
    (materials, textures): (&[usize], &[usize]),
    scene: &mut SceneTables,
) -> std::result::Result<(), String> {
    let parts = format!("/extras/{ASSEMBLY_EXTRA}/parts");
    let maps = format!("/extras/{DISPLACEMENT_MAPS_SETTING}");
    let [index] = DISPLACEMENT_TEXTURE_KEYS;
    let texture = format!("/{}/{index}", DISPLACEMENT_MAP_KEYS[0]);
    for (row, mesh) in meshes.iter().enumerate() {
        let entry = &mut scene.meshes[*mesh];
        let mut whole = true;
        let assembly = entry.pointer_mut(&parts).and_then(Value::as_array_mut);
        for part in assembly.into_iter().flatten() {
            whole &= shift_at(part, "/mesh", meshes);
            whole &= shift_list_at(part, "/materialRemap", materials);
        }
        let heights = entry.pointer_mut(&maps).and_then(Value::as_array_mut);
        for height in heights.into_iter().flatten() {
            whole &= shift_at(height, &texture, textures);
        }
        if !whole {
            return Err(lacks("meshes")(row));
        }
    }
    Ok(())
}
