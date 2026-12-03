//! A blended material whose image is a cutout is cut (`texture/cutouts.rs`); any other keeps the
//! blend mode its source authored.
//!
//! Texture written here in PNG rather than committed: shape tested,
//! reading in code expresses measured property better than binary file.
use super::*;
use crate::tests::textures::previews_source::encode;
use trillion3d_math::scalar::unit_to_byte_f32;

/// Leaf: full disc with 3-pixel softened edge, empty background.
fn sheet_png() -> Vec<u8> {
    encode(image::RgbaImage::from_fn(64, 64, |x, y| {
        let (dx, dy) = (x as f32 - 31.5, y as f32 - 31.5);
        let rayon = (dx * dx + dy * dy).sqrt();
        image::Rgba([40, 120, 40, unit_to_byte_f32((21.0 - rayon) / 3.0)])
    }))
}

/// Veil: alpha rising across the image, far too much of it between the ends to be a rim.
fn veil_png() -> Vec<u8> {
    encode(image::RgbaImage::from_fn(64, 64, |x, _| {
        image::Rgba([40, 120, 40, unit_to_byte_f32(x as f32 / 63.0)])
    }))
}

/// Textured quad with material declared in blend, of the image `png`, ready to compile.
fn scene_feuillage(png: Vec<u8>) -> (PathBuf, Options) {
    let (root, mut options) = cube_fixture();
    let source = options.source.clone();
    fs::write(source.join("feuille.png"), png).expect("texture");
    let mut gltf = read_json(&source.join("cube.gltf"));
    gltf["materials"] = json!([{"alphaMode":"BLEND","name":"feuillage",
        "pbrMetallicRoughness":{"baseColorTexture":{"index":0}}}]);
    gltf["textures"] = json!([{ "source": 0 }]);
    gltf["images"] = json!([{ "uri": "feuille.png" }]);
    gltf["meshes"][0]["primitives"][0]["material"] = json!(0);
    let bytes = serde_json::to_vec(&gltf).expect("gltf");
    fs::write(source.join("cube.gltf"), &bytes).expect("gltf");
    let mut manifest = read_json(&source.join("manifest.json"));
    manifest["runtime"]["sha256"] = json!(hash(&bytes));
    fs::write(
        source.join("manifest.json"),
        serde_json::to_vec(&manifest).expect("manifest"),
    )
    .expect("manifest");
    options.scope = "full".into();
    (root, options)
}

/// The first material of the `source.gltf` published for `options`, and the pass of its primitive.
fn published_material(options: &Options) -> (Value, Value) {
    let result = compile(options, |_| {}).expect("compile");
    let published = read_json(
        &options
            .cache
            .join("native")
            .join("full")
            .join(result["key"].as_str().expect("key"))
            .join("source.gltf"),
    );
    (
        published["materials"][0].clone(),
        result["primitives"][0]["pass"].clone(),
    )
}

// Behavior: a leaf declared in blend whose texture is present or absent at every texel but for its
// rim is cut at glTF's own half: its primitive leaves the blend path, and the published
// `source.gltf` carries the cut. The source file stays as authored.
#[test]
fn foliage_authored_in_blend_is_cut_by_its_image() {
    let (_root, options) = scene_feuillage(sheet_png());
    let source = fs::read(options.source.join("cube.gltf")).expect("source");
    let (material, pass) = published_material(&options);
    assert_eq!(material["alphaMode"], json!("MASK"));
    assert_eq!(material["alphaCutoff"], json!(0.5));
    assert_eq!(pass, json!("exact-clusters"));
    assert_eq!(
        fs::read(options.source.join("cube.gltf")).expect("source"),
        source
    );
}

// Behavior: a veil declared in blend, whose alpha is meant, stays blend: its primitive takes the
// blend path and the published `source.gltf` carries the material as authored, with no cutoff added.
#[test]
fn a_veil_authored_in_blend_stays_blend() {
    let (_root, options) = scene_feuillage(veil_png());
    let (material, pass) = published_material(&options);
    assert_eq!(material["alphaMode"], json!("BLEND"));
    assert!(material.get("alphaCutoff").is_none());
    assert_eq!(pass, json!("clustered-blend"));
}
