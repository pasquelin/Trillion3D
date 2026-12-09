//! Previews of a scene that went through an import driver. A converted format
//! writes its intermediate scene in the cache, but its images stay in the source
//! folder, next to the original file: that is the shape of a 409 MB FBX
//! whose PNGs sit beside the `.fbx`.
//!
//! The preview golden compiles a glTF delivered as-is, where the scene and its
//! images share a folder; it therefore cannot see a resolution root that moves.
//! This test looks only at that: do the previews find the bytes of an image left
//! at the source.
use super::previews_source::gradient;
use super::*;
use crate::tests::formats::import_opacity::fbx_fixture;

/// The golden FBX fixture, copied into a throwaway folder with real images beside
/// it: 40×24 PNGs, large enough for their pyramids to carry several levels. The FBX
/// names `albedo.png` as `DiffuseColor`: that is the colour texture whose preview is expected.
fn fbx_with_external_images() -> (PathBuf, Options) {
    let (root, options) = fbx_fixture(false);
    for (name, tint) in [("albedo.png", 0u8), ("opacite.png", 128u8)] {
        fs::write(options.source.with_file_name(name), gradient(|_, _| tint)).expect("png");
    }
    (root, options)
}

// Behaviour: images of a converted scene resolve under the source folder, never
// under the cache folder where the driver wrote the intermediate scene.
#[test]
fn previews_of_converted_scene_read_images_remaining_at_source() {
    let (root, options) = fbx_with_external_images();
    let result = compile(&options, |_| {}).expect("compile fbx");
    let report = &result["texturePreviews"];
    assert_eq!(
        report["colorTextures"], 1,
        "the imported scene declares a colour texture: {report}"
    );
    assert!(
        report["skipped"]["image-missing"].is_null(),
        "no image must be missing: {report}"
    );
    assert_eq!(
        report["previews"], 1,
        "the colour texture carries its preview: {report}"
    );
    fs::remove_dir_all(root).expect("cleanup");
}
