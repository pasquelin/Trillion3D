//! Pouring an already converted model into the scene under construction.
//!
//! A model a scene places (a Unity scene's, a world's actor) is read by the driver of its format
//! and yields a complete glTF. Pouring it here is copying its tables while shifting each
//! rank, once per model: later instances reuse the same meshes. No vertex is retouched, no
//! image is re-encoded; only image URIs change, to stay relative to the served directory.
use super::*;

/// Copies the model's tables into the scene. `prefix` is the path of the model's directory,
/// relative to the served directory: the model's images are named there.
/// Yields the scene rank of each model mesh.
pub(super) fn merge(gltf: &Value, bin: &[u8], prefix: &str, scene: &mut SceneTables) -> Vec<usize> {
    let views = merge_views(gltf, bin, scene);
    let accessors = merge_table(
        gltf,
        "accessors",
        &mut scene.accessors,
        &[Rule::key("bufferView", &views)],
        |_| {},
    );
    let images = merge_images(gltf, prefix, &views, scene);
    let samplers = merge_table(gltf, "samplers", &mut scene.samplers, &[], |_| {});
    scene.share_samplers(&samplers);
    let textures = merge_table(
        gltf,
        "textures",
        &mut scene.textures,
        &[
            Rule::key("source", &images),
            Rule::key("sampler", &samplers),
        ],
        |_| {},
    );
    let materials = merge_table(
        gltf,
        "materials",
        &mut scene.materials,
        &[Rule::suffix("Texture", &textures)],
        |_| {},
    );
    merge_meshes(gltf, &accessors, &materials, scene)
}

pub(crate) fn array<'a>(gltf: &'a Value, name: &str) -> &'a [Value] {
    gltf[name].as_array().map_or(&[][..], Vec::as_slice)
}
pub(crate) fn index(value: &Value, map: &[usize]) -> Option<usize> {
    map.get(value.as_u64()? as usize).copied()
}

/// Copies the model's views: `bin` is its one binary, every view on it (`flat_document`).
fn merge_views(gltf: &Value, bin: &[u8], scene: &mut SceneTables) -> Vec<usize> {
    let mut map = Vec::new();
    for view in array(gltf, "bufferViews") {
        let offset = view["byteOffset"].as_u64().unwrap_or(0) as usize;
        let length = view["byteLength"].as_u64().unwrap_or(0) as usize;
        let bytes = bin.get(offset..offset + length).unwrap_or(&[]);
        let target = view["target"].as_u64().map(|value| value as u32);
        let id = scene.bin.view(bytes, target);
        if let Some(stride) = view.get("byteStride") {
            scene.bin.views[id]["byteStride"] = stride.clone();
        }
        map.push(id);
    }
    map
}

/// Copies a model table after the scene's, each entry patched by `patch` then shifted by
/// `rules`, and yields the rank of each entry in the scene.
fn merge_table(
    gltf: &Value,
    name: &str,
    dest: &mut Vec<Value>,
    rules: &[Rule<'_>],
    patch: impl Fn(&mut Value),
) -> Vec<usize> {
    array(gltf, name)
        .iter()
        .map(|entry| {
            let mut copy = entry.clone();
            patch(&mut copy);
            retarget(&mut copy, rules);
            dest.push(copy);
            dest.len() - 1
        })
        .collect()
}

/// Model images, their URIs brought back to the served directory. The prefix is the path of the
/// model's directory: that is where its images are named, not at the scene root.
fn merge_images(
    gltf: &Value,
    prefix: &str,
    views: &[usize],
    scene: &mut SceneTables,
) -> Vec<usize> {
    merge_table(
        gltf,
        "images",
        &mut scene.images,
        &[Rule::key("bufferView", views)],
        |copy| {
            if let Some(uri) = copy["uri"].as_str() {
                // A `data:` or absolute URI names its image wherever the scene is served.
                if !prefix.is_empty() && crate::compiler::materials::relative_image_uri(uri) {
                    copy["uri"] = json!(format!("{prefix}/{uri}"));
                }
            }
        },
    )
}

/// Model meshes, and the triangle count of each, their scene ranks yielded. A primitive's accessor ranks are its
/// attributes, its indices and those of each morph target; its material comes from the other
/// table.
fn merge_meshes(
    gltf: &Value,
    accessors: &[usize],
    materials: &[usize],
    scene: &mut SceneTables,
) -> Vec<usize> {
    let rules = [
        Rule::members("attributes", accessors),
        Rule::members("targets", accessors),
        Rule::key("indices", accessors),
        Rule::key("material", materials),
    ];
    let map = merge_table(gltf, "meshes", &mut scene.meshes, &rules, |_| {});
    for mesh in &map {
        let mut triangles = 0usize;
        for primitive in array(&scene.meshes[*mesh], "primitives") {
            if let Some(indices) = primitive["indices"].as_u64() {
                triangles += scene.accessors[indices as usize]["count"]
                    .as_u64()
                    .unwrap_or(0) as usize
                    / 3;
            }
        }
        scene.mesh_triangles.push(triangles);
    }
    map
}
