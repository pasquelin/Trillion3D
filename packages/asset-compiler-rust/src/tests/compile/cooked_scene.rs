//! A scene cooked by the compiler's tests, and the source it was cooked from: one the test
//! generates, or one of the engine's own test scenes under `tests/fixtures`.
use super::silhouette::Mesh;
use super::*;
pub(in crate::tests) use crate::tests::scene_document::ENGINE_SCENES;

/// A scene, cooked.
pub(in crate::tests) struct CookedScene {
    /// The fixture's folder, erased with the scene.
    _root: Scratch,
    /// Where the cooked pages are.
    pub objects: PathBuf,
    /// The source document and its buffer.
    pub gltf: Value,
    pub bin: Vec<u8>,
    /// What the compiler returned.
    pub result: Value,
}

impl CookedScene {
    /// The source attribute `name` of cooked `primitive`, or its indices for `None`.
    fn source(&self, primitive: &Value, name: Option<&str>) -> Accessor<'_> {
        let at = |key: &str| primitive[key].as_u64().expect(key) as usize;
        let written = &self.gltf["meshes"][at("mesh")]["primitives"][at("primitive")];
        let id = name.map_or(&written["indices"], |n| &written["attributes"][n]);
        let id = id.as_u64().expect("accessor") as usize;
        accessor(&self.gltf, &self.bin, id, None).expect("accessor")
    }

    /// The source positions of cooked `primitive`, flat `xyz`.
    pub fn positions(&self, primitive: &Value) -> Vec<f32> {
        let positions = self.source(primitive, Some("POSITION")).collect_f32();
        positions.expect("positions")
    }

    /// The source normals of cooked `primitive`, flat `xyz`, when it has them.
    pub fn normals(&self, primitive: &Value) -> Option<Vec<f32>> {
        let at = |key: &str| primitive[key].as_u64().expect(key) as usize;
        let written = &self.gltf["meshes"][at("mesh")]["primitives"][at("primitive")];
        written["attributes"].get("NORMAL")?;
        Some(
            self.source(primitive, Some("NORMAL"))
                .collect_f32()
                .expect("normals"),
        )
    }

    /// The source indices of cooked `primitive`.
    pub fn indices(&self, primitive: &Value) -> Vec<u32> {
        self.source(primitive, None).collect_u32().expect("indices")
    }

    /// The source of cooked `primitive`: its positions, normals and indices.
    pub fn mesh(&self, primitive: &Value) -> Mesh {
        let points = |flat: Vec<f32>| {
            flat.as_chunks::<3>()
                .0
                .iter()
                .map(|p| p.map(f64::from))
                .collect()
        };
        Mesh {
            positions: points(self.positions(primitive)),
            normals: points(
                self.source(primitive, Some("NORMAL"))
                    .collect_f32()
                    .expect("normals"),
            ),
            indices: self.indices(primitive),
        }
    }

    /// The scene's cooked `physics.json`.
    pub fn physics(&self) -> Value {
        let full = self.objects.with_file_name("full");
        let manifest = read_json(&full.join("manifest.json"));
        let key = manifest["key"].as_str().expect("key");
        read_json(&full.join(key).join(crate::physics_cook::PHYSICS_FILE))
    }
}

/// Cooks `gltf`, whose one buffer is `bin`, named `<tag>.bin`, with `images` (file name, bytes)
/// beside it, on `simplification`, without texture families: the geometry is the subject.
pub(in crate::tests) fn cook_scene(
    tag: &str,
    gltf: Value,
    bin: Vec<u8>,
    images: &[(String, Vec<u8>)],
    simplification: &str,
) -> CookedScene {
    let (root, mut options) = gltf_fixture(tag, &gltf, &bin);
    for (uri, bytes) in images {
        let target = options.source.join(uri);
        fs::create_dir_all(target.parent().expect("image folder")).expect("image folder");
        fs::write(target, bytes).expect("image");
    }
    options.simplification = simplification.into();
    options.texture_formats = Vec::new();
    let result = compile(&options, |_| {}).expect("compile");
    let objects = objects_dir(&options.cache);
    CookedScene {
        _root: root,
        objects,
        gltf,
        bin,
        result,
    }
}

/// Cooks the engine's test scene `<folder>/<gltf>`, whose one buffer is `<tag>.bin` and whose
/// images lie beside it, found from the repository root, on `simplification`.
pub(in crate::tests) fn cook_fixture(
    folder: &str,
    gltf: &str,
    tag: &str,
    simplification: &str,
) -> CookedScene {
    let source = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../..")
        .join(folder);
    let document: Value = read_json(&source.join(gltf));
    let bin = fs::read(source.join(format!("{tag}.bin"))).expect("bin");
    // Images read from files beside the glTF; one in a buffer view or a data URI travels with it.
    let files = document["images"].as_array().into_iter().flatten();
    let images: Vec<(String, Vec<u8>)> = files
        .filter_map(|image| image["uri"].as_str())
        .filter(|uri| !uri.starts_with("data:"))
        .map(|uri| (uri.to_string(), fs::read(source.join(uri)).expect("image")))
        .collect();
    cook_scene(tag, document, bin, &images, simplification)
}
