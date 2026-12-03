//! Writing intermediate scene to cache folder: `model.gltf`, `model.bin`, and
//! `manifest.json`. Shared by ufbx conversion and scene drivers filling own
//! glTF tables; each provides only its roots and manifest source info.
use super::*;

impl SceneTables {
    /// The scene as a glTF document named by its driver (`plugin`), from its roots, its lights
    /// attached and its skins and clips moved in, never copied: taken from the tables, once.
    pub(crate) fn take_document(&mut self, plugin: &dyn ScenePlugin) -> Result<Value> {
        let generator = format!(
            "trillion3d-compiler {} ({})",
            crate::COMPILER_VERSION,
            plugin.version()
        );
        // The roots: nodes no other cites as a child.
        let roots = crate::compiler::source::nodes::hierarchy_roots(&self.nodes)?;
        let mut gltf = json!({
            "asset":{"version":"2.0","generator":generator},
            "scene":0,"scenes":[{"nodes":roots}],
            "nodes":self.nodes,"meshes":self.meshes,"materials":self.materials,
            "accessors":self.accessors,"bufferViews":self.bin.views,
            "buffers":[{"uri":"model.bin","byteLength":self.bin.bytes.len()}],
        });
        if !self.images.is_empty() {
            gltf["images"] = json!(self.images);
            gltf["samplers"] = json!(self.samplers);
            gltf["textures"] = json!(self.textures);
        }
        attach_lights(&mut gltf, &self.lights);
        let motion = [
            ("skins", &mut self.skins),
            ("animations", &mut self.animations),
        ];
        for (table, entries) in motion
            .into_iter()
            .filter(|(_, entries)| !entries.is_empty())
        {
            gltf[table] = Value::Array(std::mem::take(entries));
        }
        Ok(gltf)
    }
}

/// The manifest `source` of a converted scene, what every driver reports: its plugin, the file, the
/// counts of what it read, how many meshes and materials it made, and the import's time. A driver
/// adds the fields only it has, as `extra`.
pub(crate) fn scene_source(
    plugin: &dyn ScenePlugin,
    path: &Path,
    started: std::time::Instant,
    counts: &std::collections::BTreeMap<&'static str, usize>,
    (meshes, materials): (usize, usize),
    extra: Value,
) -> Value {
    let mut source = json!({
        "plugin": crate::plugins::provenance(plugin), "path": path.to_string_lossy(),
        "counts": counts, "meshes": meshes, "materials": materials,
        "importMs": crate::shared_math::elapsed_ms(started),
    });
    crate::support::json::merge(&mut source, extra);
    source
}

/// Writes binary, serialized document, and manifest to `directory`. `stats` gives
/// mesh-bearing nodes and triangles; `source` yields manifest `source` field,
/// evaluated once scene files written.
pub(crate) fn write_scene(
    directory: &Path,
    gltf: &[u8],
    bin: &Bin,
    (mesh_nodes, triangles): (usize, usize),
    report: &Report,
    source: impl FnOnce() -> Value,
) -> Result<()> {
    fs::create_dir_all(directory)?;
    atomic(&directory.join("model.bin"), &bin.bytes)?;
    atomic(&directory.join("model.gltf"), gltf)?;
    let mut manifest = runtime_manifest(
        "model.gltf",
        &hash(gltf),
        &[("model.bin".to_string(), hash(&bin.bytes))],
        mesh_nodes,
        triangles,
    );
    manifest["runtime"]["bytes"] = json!(gltf.len());
    manifest["source"] = source();
    manifest["unsupported"] = json!(report.unsupported);
    manifest["notes"] = json!(report.notes);
    atomic(
        &directory.join(crate::MANIFEST_POINTER),
        &serde_json::to_vec_pretty(&manifest)?,
    )
}
