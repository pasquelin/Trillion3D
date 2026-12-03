//! An occlusion map that holds nothing: a blank one leaves no occlusion in `scene-tables.json`.
use super::*;

use super::scene_tables::tables_of;

/// The material table of the fixture whose only material reads occlusion from a 2 × 1 image whose
/// red texels are `reds`.
fn occlusion_row(reds: [u8; 2]) -> Value {
    let (_root, mut options) = fixture();
    image::RgbaImage::from_fn(2, 1, |x, _| image::Rgba([reds[x as usize], 0, 0, 255]))
        .save(options.source.join("occlusion.png"))
        .expect("image");
    let mut gltf = read_gltf(&options);
    gltf["images"] = json!([{"uri":"occlusion.png"}]);
    gltf["textures"] = json!([{"source":0}]);
    gltf["materials"] = json!([{"occlusionTexture":{"index":0,"strength":0.25}}]);
    gltf["meshes"][0]["primitives"][0]["material"] = json!(0);
    write_gltf(&options, &gltf, None);
    options.scope = "full".into();
    tables_of(&options)["materials"][0].clone()
}

#[test]
fn a_blank_occlusion_map_leaves_no_occlusion_in_the_table() {
    let blank = occlusion_row([0, 0]);
    assert_eq!(blank["aoMap"], Value::Null);
    assert_eq!(blank["aoIntensity"], json!(1.0));
    let dim = occlusion_row([0, 1]);
    assert_eq!(dim["aoMap"]["texture"], json!(0));
    assert_eq!(dim["aoIntensity"], json!(0.25));
}
