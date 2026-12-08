//! Common harness of golden fixtures: compile a scene shipped with the package
//! into a throwaway cache, then reread everything a golden compares — the output
//! of `compile`, the slim manifest and the binary sidecars. Each golden family
//! adds its own digest there, never its own harness: two ways to compile a
//! fixture are two truths.
use super::*;

/// A compiled golden fixture. The throwaway cache is erased with the structure,
/// including when the assertion that follows fails and takes the test with it.
pub(super) struct GoldenRun {
    pub result: Value,
    pub slim: Value,
    /// The sidecar of the mesh page, and the head's: the texture previews.
    pub binary: Vec<u8>,
    pub previews: Vec<u8>,
    /// The previews' pixel file, beside the head's sidecar: what its pixel column holds.
    pub pixels: Vec<u8>,
    /// What compilation published along the way: a driver's step is proven in its report.
    pub reports: Vec<Value>,
    /// Throwaway cache: a driver's intermediate scene and products published by the compiler.
    pub(super) cache: PathBuf,
    root: PathBuf,
}
impl Drop for GoldenRun {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.root);
    }
}

/// Folder of a golden fixture, named by its path under `tests/fixtures/formats/`.
pub(crate) fn golden_dir(relative: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../tests/fixtures/formats")
        .join(relative)
}

/// Compiles `<dir>/<name>.gltf`: the golden of a scene delivered as-is.
pub(super) fn compile_golden(dir: &Path, name: &str) -> GoldenRun {
    compile_golden_source(&dir.join(format!("{name}.gltf")), name)
}

/// Compiles any source — a file of a format a driver claims, or a folder — with
/// the same options for every golden: one thread and no simplification, so the
/// output depends only on the scene. A driver's golden therefore enters through
/// the router, like any compiler caller, and knows no more than it which format
/// it is given.
pub(super) fn compile_golden_source(source: &Path, name: &str) -> GoldenRun {
    let (result, reports, options, root) = compiled(source, name);
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let paged = paged(&directory);
    let [previews, binary] = <[Vec<u8>; 2]>::try_from(paged.sidecars).expect("head and one mesh");
    let pixels = pixel_file(&directory, &paged.manifest);
    GoldenRun {
        result,
        slim: paged.manifest,
        binary,
        previews,
        pixels,
        reports,
        cache: options.cache.clone(),
        root,
    }
}

/// What compiling `source` with the golden options answers, for a scene that has no mesh page to
/// reread — a groom alone. Its throwaway root is erased at once.
pub(super) fn compile_golden_answer(source: &Path, name: &str) -> Value {
    let (result, _, _, root) = compiled(source, name);
    let _ = fs::remove_dir_all(&root);
    result
}

/// The one compile of the goldens: the answer, the reports it published, its options and the
/// throwaway root that carries them.
fn compiled(source: &Path, name: &str) -> (Value, Vec<Value>, Options, PathBuf) {
    let (options, root) = golden_options(source, name);
    let reports = std::sync::Mutex::new(Vec::new());
    let result = compile(&options, |report| {
        reports.lock().expect("reports").push(report);
    })
    .unwrap_or_else(|e| panic!("{name}: compile: {e}"));
    (
        result,
        reports.into_inner().expect("reports"),
        options,
        root,
    )
}

/// Refusal code of a source the compiler does not accept, with the same options
/// as a golden: what a driver refuses is fixed like what it produces, and by the
/// same path.
pub(super) fn refused_golden_source(source: &Path, name: &str) -> String {
    let (options, root) = golden_options(source, name);
    let refusal = compile(&options, |_| {})
        .err()
        .unwrap_or_else(|| panic!("{name}: this source had to be refused"));
    let _ = fs::remove_dir_all(&root);
    refusal.code.to_string()
}

/// The eight bytes a PNG opens with: what a driver that only asks whether an image is there reads.
pub(super) const PNG_SIGNATURE: &[u8] = b"\x89PNG\r\n\x1a\n";

/// What `read` makes, with the golden options, of the source `files[0]` written in a throwaway
/// folder with the files beside it, each a path under that folder and its bytes; the folder is
/// erased once read.
pub(super) fn throwaway_source<T>(
    tag: &str,
    files: &[(&str, &[u8])],
    read: fn(&Path, &str) -> T,
) -> T {
    let dir = scratch("source", tag);
    for (path, bytes) in files {
        let file = dir.join(path);
        fs::create_dir_all(file.parent().expect("a folder")).expect("folder");
        fs::write(&file, bytes).expect("file");
    }
    let answer = read(&dir.join(files[0].0), tag);
    fs::remove_dir_all(&dir).ok();
    answer
}

/// Common options, and the throwaway root that carries them; the compute bench compiles
/// its fixtures with them too.
pub(crate) fn golden_options(source: &Path, name: &str) -> (Options, PathBuf) {
    let root = scratch("golden", name);
    let options = Options {
        resource_base: "/assets".into(),
        triangle_budget: 1_000_000,
        ..options(source.to_path_buf(), root.join("cache"))
    };
    (options, root)
}

impl GoldenRun {
    /// Intermediate scene a named driver wrote in the cache: its manifest and glTF.
    pub(super) fn prepared(&self, plugin: &str) -> (Value, Value) {
        let directory = self.prepared_dir(plugin);
        let manifest = fs::read(directory.join("manifest.json")).expect("manifest.json");
        let gltf = fs::read(directory.join("model.gltf")).expect("model.gltf");
        (
            serde_json::from_slice(&manifest).expect("manifest.json is valid JSON"),
            serde_json::from_slice(&gltf).expect("model.gltf is valid JSON"),
        )
    }

    /// Cache folder where a named driver wrote its intermediate scene.
    pub(super) fn prepared_dir(&self, plugin: &str) -> PathBuf {
        let imports = self.cache.join("native").join("imports");
        let entries = fs::read_dir(&imports).expect("imports directory");
        for entry in entries.flatten() {
            let manifest: Value = match fs::read(entry.path().join("manifest.json"))
                .map(|bytes| serde_json::from_slice(&bytes).expect("manifest.json is valid JSON"))
            {
                Ok(manifest) => manifest,
                Err(_) => continue,
            };
            if manifest
                .pointer("/source/plugin/name")
                .and_then(Value::as_str)
                == Some(plugin)
            {
                return entry.path();
            }
        }
        panic!("no intermediate scene written by driver {plugin}");
    }
}

/// What every scene-driver golden fixes, whichever the format: driver provenance,
/// what it counted and refused, the intermediate scene frame it wrote, and the two
/// numbers the compiler kept of it. Each family then adds what is its own.
pub(super) fn scene_digest(run: &GoldenRun, plugin: &str) -> (Value, Value, Value) {
    let (manifest, gltf) = run.prepared(plugin);
    let digest = json!({
      "formatVersion": run.result["formatVersion"],
      "plugin": manifest["source"]["plugin"],
      "counts": manifest["source"]["counts"],
      "unsupported": manifest["unsupported"],
      "notes": manifest["notes"],
      "meshNodes": manifest["runtime"]["meshNodes"],
      "trianglesAcrossNodes": manifest["runtime"]["trianglesAcrossNodes"],
      "roots": gltf["scenes"][0]["nodes"],
      "nodes": gltf["nodes"],
      "meshNames": gltf["meshes"].as_array().expect("meshes").iter()
                       .map(|mesh| mesh["name"].clone()).collect::<Vec<Value>>(),
      "compiled": {
        "selectedTriangles": run.result["selectedTriangles"],
        "totalNodes": run.result["totalNodes"],
      },
    });
    (digest, manifest, gltf)
}

/// Compares `digest`, what a golden fixes of its compiled fixture, to the versioned expected of
/// `dir`, without the two fields that are only prose.
pub(super) fn assert_golden(dir: &Path, digest: Value) {
    let mut expected: Value = read_json(&dir.join("expected.json"));
    if let Some(object) = expected.as_object_mut() {
        object.remove("case");
        object.remove("rule");
    }
    assert_eq!(
        digest,
        expected,
        "fixture {}: compiled output diverges from expected.json",
        dir.display()
    );
}

/// Writes the expected of a fixture that regenerates: the digest the golden will
/// compare, plus the two prose fields `assert_golden` then strips. Those are
/// kept as they were when the file existed; given values serve only first write.
pub(super) fn write_expected(dir: &Path, mut expected: Value, case: &str, rule: &str) {
    let previous: Option<Value> = fs::read(dir.join("expected.json"))
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok());
    let object = expected.as_object_mut().expect("expected");
    for (field, fallback) in [("case", case), ("rule", rule)] {
        let kept = previous
            .as_ref()
            .and_then(|value| value.get(field))
            .cloned()
            .unwrap_or_else(|| json!(fallback));
        object.insert(field.into(), kept);
    }
    let text = serde_json::to_vec_pretty(&expected).expect("expected");
    fs::write(dir.join("expected.json"), &text).expect("expected.json");
    println!("fixture written to {}", dir.display());
}

/// Writes the glTF scene `name` of a fixture that regenerates into `dir`: its binary, then its JSON.
pub(super) fn write_scene(dir: &Path, name: &str, bin: &[u8], gltf: &Value) {
    fs::write(dir.join(format!("{name}.bin")), bin).expect("binary");
    let text = serde_json::to_vec_pretty(gltf).expect("glTF");
    fs::write(dir.join(format!("{name}.gltf")), &text).expect("scene");
}

/// The rank and the entry of `gltf`'s `list` (`nodes`, `materials`) named `name`, if any.
pub(crate) fn named_in<'a>(gltf: &'a Value, list: &str, name: &str) -> Option<(usize, &'a Value)> {
    (gltf[list].as_array().expect(list).iter().enumerate()).find(|(_, entry)| entry["name"] == name)
}

/// The glTF material of this name, in a compiled scene.
pub(crate) fn material<'a>(gltf: &'a Value, name: &str) -> &'a Value {
    let named = named_in(gltf, "materials", name);
    named
        .unwrap_or_else(|| panic!("no material named {name}"))
        .1
}
