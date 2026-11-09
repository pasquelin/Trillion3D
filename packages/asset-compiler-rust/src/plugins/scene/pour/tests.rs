//! The pour's choices: what refuses the job, what a map leaves out.
use super::*;

// Behaviour: a rank a map leaves out names nothing in the scene: never another row.
#[test]
fn an_unmapped_rank_names_nothing() {
    let map = [5, UNMAPPED, 7];
    let ranks = [0, 1, 2, 3].map(|rank| index(&serde_json::json!(rank), &map));
    assert_eq!(ranks, [Some(5), None, Some(7), None]);
}

// Behaviour: only the job's budget — the admission's, a `.blend`'s — and a cancellation stop the
// job, from the driver or the reading; any other refusal leaves the model out, told — a driver's
// with its code, a reading's as a file that does not read back —: a required extension, an
// archive's own limits among them.
#[test]
fn only_the_budget_and_a_cancellation_stop_the_job() {
    let stopping = [
        CompilerError::over_budget("why"),
        super::super::blend::too_large("why"),
        CompilerError::cancelled(),
    ];
    for error in stopping {
        for driver in [true, false] {
            let code = error.code;
            let of = Unpoured::of("m.glb", error.clone(), driver);
            assert!(
                matches!(of, Unpoured::Refused(ref e) if e.code == code && e.stops_job()),
                "{code}"
            );
        }
    }
    let left_out = ["UNSUPPORTED_EXTENSION", super::super::archive::TOO_LARGE];
    for code in left_out {
        let of = Unpoured::of("m.fbx", CompilerError::new(code, "why"), true);
        assert!(
            matches!(of, Unpoured::ImportFailed(ref note) if note.contains(code)),
            "{code}"
        );
        let of = Unpoured::of("m.glb", CompilerError::new(code, "why"), false);
        assert!(matches!(of, Unpoured::BufferUnreadable(_)), "{code}");
    }
}

// Behaviour: a view no accessor or image cites — the compressed bytes a decoding left — is not
// copied into the scene; one an image or a sparse accessor cites is, its rank shifted.
#[test]
fn a_view_nothing_cites_is_not_copied() {
    let mut gltf = serde_json::json!({
        "bufferViews": [{"byteLength": 4}, {"byteOffset": 4, "byteLength": 4},
            {"byteOffset": 8, "byteLength": 4}, {"byteOffset": 12, "byteLength": 4}],
        "accessors": [{"bufferView": 0, "count": 1, "componentType": 5126, "type": "SCALAR",
            "sparse": {"count": 1, "indices": {"bufferView": 3, "componentType": 5125},
                "values": {"bufferView": 0}}}],
        "images": [{"bufferView": 2, "mimeType": "image/png"}],
    });
    let mut scene = SceneTables::default();
    let cited = tables::cited(&gltf, (&[0; 16], 2)).expect("cited");
    assert_eq!(
        cited.bytes,
        2 + 3 * 4,
        "each cited view, the first after the end's padding"
    );
    let (_, accessors) = tables::merge(&mut gltf, cited, &mut scene).expect("poured");
    assert_eq!(
        scene.bin.views.len(),
        3,
        "the view nothing cites is left out"
    );
    let sparse = &scene.accessors[accessors[0]]["sparse"];
    assert_eq!(sparse["indices"]["bufferView"], serde_json::json!(2));
    assert_eq!(scene.images[0]["bufferView"], serde_json::json!(1));
}

// Behaviour: a view the model cites that lies outside its binary refuses the pour, naming it.
#[test]
fn a_cited_view_outside_the_binary_is_refused() {
    let gltf = serde_json::json!({
        "bufferViews": [{"byteOffset": 8, "byteLength": 16}],
        "accessors": [{"bufferView": 0, "count": 1, "componentType": 5126, "type": "SCALAR"}],
    });
    let refused = tables::cited(&gltf, (&[0; 16], 0)).map(|cited| cited.bytes);
    assert!(refused.is_err_and(|why| why.contains("bufferViews[0]")));
}

// Behaviour: a texture's sampler or image and a material's texture past their tables, or no rank,
// name nothing, their key dropped, as compiling the model alone reads them — the default sampling,
// no image, no texture —; a primitive's accessor past its table still refuses the pour.
#[test]
fn a_reference_the_model_alone_reads_as_none_is_dropped() {
    let mut gltf = serde_json::json!({
        "samplers": [{}], "images": [{"uri": "a.png"}],
        "textures": [{"source": 9, "sampler": 7}, {"source": 0, "sampler": "x"}],
        "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 5}},
            "normalTexture": {"index": 1}}],
    });
    let mut scene = SceneTables::default();
    let cited = tables::cited(&gltf, (&[], 0)).expect("cited");
    tables::merge(&mut gltf, cited, &mut scene).expect("poured");
    let none = serde_json::json!({});
    assert_eq!(
        scene.textures,
        [none.clone(), serde_json::json!({"source": 0})]
    );
    let material = &scene.materials[0];
    assert_eq!(material["pbrMetallicRoughness"]["baseColorTexture"], none);
    assert_eq!(material["normalTexture"], serde_json::json!({"index": 1}));
    let mut broken =
        serde_json::json!({"meshes": [{"primitives": [{"attributes": {"POSITION": 9}}]}]});
    let cited = tables::cited(&broken, (&[], 0)).expect("cited");
    assert!(tables::merge(&mut broken, cited, &mut scene).is_err());
}

// Behaviour: a rank given as `null` names nothing, its key removed, as compiling the model alone
// reads it: no material.
#[test]
fn a_null_rank_names_nothing() {
    let mut gltf = serde_json::json!({
        "meshes": [{"primitives": [{"attributes": {}, "material": null}]}],
    });
    let mut scene = SceneTables::default();
    let cited = tables::cited(&gltf, (&[], 0)).expect("cited");
    let (meshes, _) = tables::merge(&mut gltf, cited, &mut scene).expect("poured");
    let primitive = &scene.meshes[meshes[0]]["primitives"][0];
    assert_eq!(primitive, &serde_json::json!({"attributes": {}}));
}
