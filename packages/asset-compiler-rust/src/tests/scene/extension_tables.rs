//! Correctness of `scene-tables.json` beyond the fields the engine record reads: the cameras the
//! nodes carry (their lamps are `lights.json`'s alone), a blended surface, and the physical extensions a surface declares, written under
//! the host's own parameter names so that nothing a surface declares is lost on the way.
//!
//! Provenance of every case: the glTF the compilation itself publishes as `source.gltf`, built
//! here from the repository's own triangle fixture (`tests/base.rs`); each case names the glTF
//! field it comes from.
use super::*;

use super::scene_tables::{published, published_folder, with_bounds};

#[test]
fn the_cameras_are_carried_as_declared_and_the_lamps_only_by_lights_json() {
    // A lamp of a type `KHR_lights_punctual` does not name sits beside two it does: the compile
    // goes through, `lights.json` counts it rejected, and the tables read no lamp of their own.
    let (_root, directory) = published_folder(|gltf| {
        gltf["extensionsUsed"] = json!(["KHR_lights_punctual"]);
        gltf["extensions"] = json!({"KHR_lights_punctual":{"lights":[
            {"name":"lamp","type":"spot","color":[1.0,0.5,0.25],"intensity":3.0,"range":9.0,
                "spot":{"innerConeAngle":0.1,"outerConeAngle":0.5}},
            {"type":"directional"},
            {"type":"area"},
        ]}});
        gltf["nodes"] = json!([
            {"mesh":0,"children":[1,2,3]},
            {"extensions":{"KHR_lights_punctual":{"light":0}}},
            {"extensions":{"KHR_lights_punctual":{"light":1}},"camera":0},
            {"extensions":{"KHR_lights_punctual":{"light":2}}},
        ]);
        gltf["cameras"] =
            json!([{"name":"eye","type":"perspective","perspective":{"yfov":0.8,"znear":0.1}}]);
    });
    let tables = read_json(&directory.join("scene-tables.json"));
    assert_eq!(tables["nodes"][2]["camera"], json!(0));
    assert_eq!(
        tables["cameras"][0],
        json!({"name":"eye","type":"perspective","yfov":0.8,"aspectRatio":null,"xmag":null,
            "ymag":null,"znear":0.1,"zfar":null}),
        "a camera as declared, its silent fields silent"
    );
    assert!(
        tables.get("lights").is_none(),
        "no second reading of a lamp"
    );
    let nodes = tables["nodes"].as_array().expect("nodes");
    assert!(nodes.iter().all(|node| node.get("light").is_none()));
    let lights = read_json(&directory.join("lights.json"));
    let kinds: Vec<&str> = lights["lights"]
        .as_array()
        .expect("lights")
        .iter()
        .filter_map(|light| light["kind"].as_str())
        .collect();
    assert_eq!(kinds, ["spot", "directional"]);
    assert_eq!(lights["lights"][0]["color"], json!([1.0, 0.5, 0.25]));
    assert_eq!(lights["rejected"], json!({"light-unsupported-type":1}));
}

#[test]
fn a_blended_surface_and_its_physical_extensions_are_carried() {
    let (_root, tables) = published(|gltf| {
        gltf["textures"] = json!([{"source":0,"name":"coat"}]);
        gltf["images"] = json!([{"uri":"coat.png"}]);
        gltf["materials"] = json!([{
            "pbrMetallicRoughness":{"baseColorFactor":[1.0,1.0,1.0,0.25]},
            "alphaMode":"BLEND",
            "extensions":{
                "KHR_materials_clearcoat":{"clearcoatFactor":0.5,"clearcoatTexture":{"index":0},
                    "clearcoatNormalTexture":{"index":0,"scale":2.0}},
                "KHR_materials_sheen":{"sheenColorFactor":[0.1,0.2,0.3]},
                "KHR_materials_specular":{"specularFactor":0.75},
            },
        }]);
        gltf["meshes"][0]["primitives"][0]["material"] = json!(0);
    });
    let m = &tables["materials"][0];
    assert_eq!(
        (
            m["kind"].clone(),
            m["alphaMode"].clone(),
            m["opacity"].clone()
        ),
        (json!("physical"), json!("BLEND"), json!(0.25))
    );
    assert_eq!(tables["textures"][0]["name"], json!("coat"));
    let slot = json!({"texture":0,"texCoord":0,"slotTexCoord":0,"transform":null});
    assert_eq!(
        m["extensions"],
        json!({
            "clearcoat":0.5,"clearcoatMap":slot,"clearcoatNormalMap":slot,"clearcoatNormalScale":2.0,
            "specularIntensity":0.75,"specularColor":[1.0,1.0,1.0],
        }),
        "the host's names and defaults, nothing the material does not declare, and no sheen: the clear coat takes the surface before the cloth"
    );
}

// What a material declares and the image does not show is told on the tables' step as every
// warning of it is (`TablesWarning`): its code, the material's rank, and words naming the
// material — where it carried the material's name in place of its rank, and no words.
#[test]
fn a_material_s_extensions_the_image_does_not_show_are_told_by_rank_and_in_words() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut gltf = read_gltf(&options);
    with_bounds(&mut gltf);
    gltf["materials"] = json!([{"name": "glass", "extensions": {
        "KHR_materials_specular": {"specularColorFactor": [1.0, 0.5, 0.5]},
        "KHR_materials_iridescence": {"iridescenceFactor": 1.0},
        "KHR_materials_sheen": {},
        "KHR_materials_clearcoat": {"clearcoatFactor": 1.0},
    }}]);
    gltf["meshes"][0]["primitives"][0]["material"] = json!(0);
    write_gltf(&options, &gltf, None);
    let told = std::sync::Mutex::new(Vec::new());
    compile(&options, |event| {
        if event["phase"] == "tables" {
            let warnings = event["warnings"].as_array().cloned().unwrap_or_default();
            told.lock().expect("told").extend(warnings);
        }
    })
    .expect("compile");
    let glass = |code: &str, what: &str| json!({"code": code, "material": 0, "message": format!("material glass: {what}")});
    assert_eq!(
        told.into_inner().expect("told"),
        [
            glass(
                "gltf-specular-color-not-drawn",
                "its specular colour is kept, not drawn"
            ),
            glass(
                "gltf-iridescence-not-drawn",
                "its iridescence is kept, not drawn"
            ),
            glass(
                "gltf-sheen-dropped",
                "its sheen is dropped: its coat or its transmission takes the surface",
            ),
        ]
    );
    fs::remove_dir_all(root).expect("cleanup");
}

#[test]
fn morph_targets_and_their_weights_are_laid_out() {
    // One target moving the fixture triangle's positions, a default weight on the mesh and an
    // override on the node: what the host blends, laid out as the document declares it.
    let (_root, tables) = published(|gltf| {
        gltf["accessors"].as_array_mut().expect("accessors").push(
            json!({"bufferView":0,"componentType":5126,"type":"VEC3","count":3,
                "min":[0.0,0.0,0.0],"max":[1.0,1.0,0.0]}),
        );
        gltf["meshes"][0]["primitives"][0]["targets"] = json!([{"POSITION":2}]);
        gltf["meshes"][0]["weights"] = json!([0.5]);
        gltf["nodes"][0]["weights"] = json!([0.25]);
    });
    let source = &tables["document"];
    let targets = &source["meshes"][0]["primitives"][0]["targets"];
    assert_eq!(targets.as_array().map(Vec::len), Some(1), "{tables}");
    assert!(
        targets[0]["POSITION"].is_u64(),
        "the target names its accessor"
    );
    assert_eq!(source["meshes"][0]["weights"], json!([0.5]));
    assert_eq!(tables["nodes"][0]["weights"], json!([0.25]));
}

// A texture whose only image is an extension's (`EXT_texture_webp`,
// `EXT_texture_avif`) keeps it, as the table publishes it — the extension's first,
// before the core `source`.
#[test]
fn a_texture_keeps_the_image_its_webp_or_avif_extension_names() {
    let (_root, tables) = published(|gltf| {
        gltf["extensionsUsed"] = json!(["EXT_texture_webp", "EXT_texture_avif"]);
        gltf["images"] = json!([{"uri":"a.png"},{"uri":"b.webp"},{"uri":"c.avif"}]);
        gltf["textures"] = json!([
            {"extensions":{"EXT_texture_webp":{"source":1}}},
            {"extensions":{"EXT_texture_avif":{"source":2}}},
            {"source":0,"extensions":{"EXT_texture_webp":{"source":1}}},
            {"source":0},
        ]);
    });
    let images: Vec<_> = (0..4)
        .map(|i| tables["textures"][i]["image"].clone())
        .collect();
    assert_eq!(images, [json!(1), json!(2), json!(1), json!(0)]);
}
