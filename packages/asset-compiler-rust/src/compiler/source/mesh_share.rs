//! Meshes of identical content, shared before anything is cooked.
//!
//! Two meshes whose primitives read the same bytes, with the same material and the same fields,
//! are one mesh placed twice: every node naming the later one is pointed at the first, so their
//! content is cooked once, listed once in the manifest and written on the same pages, exactly what
//! the scene compiles to when it instances the mesh itself. Content is compared, not names: an
//! accessor is its declared layout and the bytes of its elements read through its view and
//! stride, so two copies of a buffer in two views are one content, and a single differing bit
//! (−0 against +0, another NaN payload) keeps two meshes apart. A sparse accessor, or one that
//! cannot be read, is only ever equal to itself: validation further on reports it. A
//! mesh a skinned node names is left alone, so no mesh becomes skinned by sharing. Whole meshes
//! are compared: two meshes that share only some of their primitives are cooked apart.
//!
//! Beside its content, only what the job's rules say of a mesh keeps it apart (`told`), so that
//! sharing changes nothing a rule resolves: a rule naming meshes answers its name — a node's
//! settings read on the mesh it draws (`mesh_rules`) —, and what the job settles of the mesh from
//! every node drawing it, whatever names that node — its build, its voxelization (`settled`) —
//! must be the same. Two meshes a rule tells apart stay two, whatever names them; a job with no
//! rule shares by content alone.
use crate::compiler::args::mesh_build::MeshBuild;
use crate::compiler::args::name_match::{naming_rules, NameMatch};
use crate::compiler::source::assembly::voxelized_meshes;
use crate::*;
use sha2::{Digest, Sha256};
use std::collections::HashMap;

/// Accessor fields that make its layout; the bytes of its elements are hashed apart.
const LAYOUT: [&str; 6] = ["componentType", "type", "normalized", "count", "min", "max"];

/// The match of every rule of the job `o` that names a mesh, whichever option holds it
/// (`naming_rules`): what can tell two meshes apart by their names. `Err` as the job's options
/// refuse.
pub(crate) fn mesh_rules(o: &Options) -> Result<Vec<&NameMatch>> {
    let mut rules = naming_rules(o)?;
    // A match with no mesh pattern says nothing of a mesh, whatever its name.
    rules.retain(|rule| rule.mesh_verdict(None).is_some());
    Ok(rules)
}

/// What the job `o` says of each mesh of `g`, by rank, read once before anything is shared: the
/// answer of each rule naming meshes to its name (`mesh_rules`), and what the job settles of it
/// (`settled`). `Err` as the job's options, or a mesh's own settings, refuse.
pub(crate) fn told(o: &Options, g: &Value) -> Result<Vec<Value>> {
    let rules = mesh_rules(o)?;
    let meshes = g.get("meshes").and_then(Value::as_array);
    let names = (meshes.into_iter().flatten()).map(|mesh| mesh.get("name").and_then(Value::as_str));
    let answers =
        names.map(|name| Value::from_iter(rules.iter().filter_map(|rule| rule.mesh_verdict(name))));
    let told = answers.zip(settled(o, g)?);
    Ok(told
        .map(|(answers, settled)| json!([answers, settled]))
        .collect())
}

/// What the job `o` settles of each mesh of `g` from every node drawing it, by rank — the class of
/// its build among the meshes' (`MeshBuildOptions::meshes`) and whether it is voxelized
/// (`voxelized_meshes`) —: a rule naming one node of two drawing identical meshes, by its name, its
/// rank or its extras, settles them apart. `Err` as the job's options, or a mesh's own settings,
/// refuse.
fn settled(o: &Options, g: &Value) -> Result<Vec<Value>> {
    let builds = o.mesh_build()?.meshes(g)?;
    let voxelized = voxelized_meshes(o, g)?;
    let mut classes: Vec<&MeshBuild> = Vec::new();
    let mut settled = Vec::with_capacity(builds.len());
    for (mesh, build) in builds.iter().enumerate() {
        let class = match classes.iter().position(|known| *known == build) {
            Some(class) => class,
            None => {
                classes.push(build);
                classes.len() - 1
            }
        };
        settled.push(json!([class, voxelized.contains(&mesh)]));
    }
    Ok(settled)
}

/// Points every node at the first mesh of identical content that the job tells nothing apart from
/// (`told`, by mesh rank: none told of a mesh past it); returns the nodes re-pointed.
pub(crate) fn share_identical_meshes(g: &mut Value, bin: &[u8], told: &[Value]) -> usize {
    let shared = duplicates(g, bin, told);
    let mut repointed = 0;
    for node in g
        .get_mut("nodes")
        .and_then(Value::as_array_mut)
        .into_iter()
        .flatten()
    {
        let mesh = node.get("mesh").and_then(Value::as_u64);
        if let Some(&first) = mesh.and_then(|mesh| shared.get(&(mesh as usize))) {
            node["mesh"] = json!(first);
            repointed += 1;
        }
    }
    repointed
}

/// Each mesh that repeats an earlier one, the job telling them nothing apart (`told`), mapped to
/// that earlier one. Layouts are compared first, with no byte read; only meshes whose layouts meet
/// have their bytes hashed.
fn duplicates(g: &Value, bin: &[u8], told: &[Value]) -> BTreeMap<usize, usize> {
    let (Some(meshes), Some(nodes)) = (
        g.get("meshes").and_then(Value::as_array),
        g.get("nodes").and_then(Value::as_array),
    ) else {
        return BTreeMap::new();
    };
    let mesh_of = |node: &Value| Some(node.get("mesh")?.as_u64()? as usize);
    let skinned: BTreeSet<usize> = (nodes.iter())
        .filter(|node| node.get("skin").is_some())
        .filter_map(mesh_of)
        .collect();
    let unskinned: BTreeSet<usize> = (nodes.iter())
        .filter_map(mesh_of)
        .filter(|mesh| *mesh < meshes.len() && !skinned.contains(mesh))
        .collect();
    let told = |mesh: usize| told.get(mesh).unwrap_or(&Value::Null);
    let mut by_layout: BTreeMap<String, Vec<usize>> = BTreeMap::new();
    for mesh in unskinned {
        let key = signature(&meshes[mesh], told(mesh), &mut |id| layout(g, id)).to_string();
        by_layout.entry(key).or_default().push(mesh);
    }
    let mut contents: HashMap<usize, Value> = HashMap::new();
    let mut shared = BTreeMap::new();
    for candidates in by_layout.into_values().filter(|group| group.len() > 1) {
        let mut first_of: BTreeMap<String, usize> = BTreeMap::new();
        for mesh in candidates {
            let key = signature(&meshes[mesh], told(mesh), &mut |id| {
                contents
                    .entry(id)
                    .or_insert_with(|| content(g, bin, id))
                    .clone()
            });
            let first = *first_of.entry(key.to_string()).or_insert(mesh);
            if first != mesh {
                shared.insert(mesh, first);
            }
        }
    }
    shared
}

/// A mesh with what the job says of it, `told`, in place of its name, each accessor it reads
/// replaced by `accessor(id)`.
fn signature(mesh: &Value, told: &Value, accessor: &mut impl FnMut(usize) -> Value) -> Value {
    let mut mesh = mesh.clone();
    if let Some(fields) = mesh.as_object_mut() {
        fields.insert("name".into(), told.clone());
    }
    let mut replace = |slot: &mut Value| {
        if let Some(id) = slot.as_u64() {
            *slot = accessor(id as usize);
        }
    };
    let primitives = mesh.get_mut("primitives").and_then(Value::as_array_mut);
    for primitive in primitives.into_iter().flatten() {
        for (field, value) in primitive.as_object_mut().into_iter().flatten() {
            match (field.as_str(), value) {
                ("indices", slot) => replace(slot),
                ("attributes", Value::Object(slots)) => slots.values_mut().for_each(&mut replace),
                ("targets", Value::Array(targets)) => (targets.iter_mut())
                    .filter_map(Value::as_object_mut)
                    .flat_map(|slots| slots.values_mut())
                    .for_each(&mut replace),
                _ => {}
            }
        }
    }
    mesh
}

/// Accessor `id` when it can be equal to no other: sparse, missing or unreadable.
fn only(id: usize) -> Value {
    json!({ "accessor": id })
}

/// The declared layout of accessor `id`; a sparse or missing one is only itself.
fn layout(g: &Value, id: usize) -> Value {
    let found = g
        .get("accessors")
        .and_then(Value::as_array)
        .and_then(|accessors| accessors.get(id));
    match found {
        Some(a) if a.get("sparse").is_none() => {
            LAYOUT.iter().map(|&f| json!([f, a.get(f)])).collect()
        }
        _ => only(id),
    }
}

/// The layout of accessor `id` and the digest of its element bytes, or `id` alone when it is
/// sparse or cannot be read.
fn content(g: &Value, bin: &[u8], id: usize) -> Value {
    match (layout(g, id), element_digest(g, bin, id)) {
        (Value::Array(mut fields), Some(digest)) => {
            fields.push(json!(digest));
            Value::Array(fields)
        }
        _ => only(id),
    }
}

/// SHA-256 of the accessor's elements, each element's bytes read through its view and stride.
fn element_digest(g: &Value, bin: &[u8], id: usize) -> Option<String> {
    // `accessor` refuses a view-less accessor unless it is sparse, and a sparse one is only itself.
    let a = accessor(g, bin, id, None)
        .ok()
        .filter(|a| a.has_buffer_view)?;
    let mut sha = Sha256::new();
    for element in a.elements() {
        sha.update(element);
    }
    Some(hex_of(sha.finalize()))
}
