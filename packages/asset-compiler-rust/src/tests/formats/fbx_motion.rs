//! An FBX that bends: a leaf skinned to one bone, a blend shape that curls it, and a stack
//! that slides the bone two metres in one second. The conversion writes a skin, a morph target
//! and a clip; the compilation pages the skinned leaf and tables its motion.
use super::*;
use crate::tests::scene::scene_tables::tables_of;

/// The text of the fixture `bend.fbx`.
fn bend() -> String {
    fs::read_to_string(golden_dir("import-fbx").join("bend.fbx")).expect("fixture")
}

/// `bend.fbx`, each `(from, to)` of `edits` replaced in turn, written as `name` in a throwaway
/// root: that root, and options reading it.
fn bent(name: &str, edits: &[(&str, &str)]) -> (PathBuf, Options) {
    let (root, mut options) = fixture();
    let text = (edits.iter()).fold(bend(), |text, &(from, to)| text.replace(from, to));
    options.source = root.join(name);
    fs::write(&options.source, text).expect("fbx");
    (root, options)
}

/// The scene tables of `bend.fbx` edited by `edits`, compiled whole as `name`; `why` says what
/// the compilation must accept.
fn compiled_tables(name: &str, edits: &[(&str, &str)], why: &str) -> Value {
    let (root, mut options) = bent(name, edits);
    options.scope = "full".into();
    compile(&options, |_| {}).expect(why);
    let tables = tables_of(&options);
    fs::remove_dir_all(root).expect("cleanup");
    tables
}

/// The channel of the first clip of `tables` that drives `path`.
fn channel<'a>(tables: &'a Value, path: &str) -> &'a Value {
    let channels = tables["animations"][0]["channels"].as_array();
    let found = channels
        .expect("channels")
        .iter()
        .find(|c| c["path"] == path);
    found.expect(path)
}

/// The error text of `bend.fbx` edited by `edits` and compiled as `name`; `why` says why it must
/// be refused.
fn refusal(name: &str, edits: &[(&str, &str)], why: &str) -> String {
    let (root, options) = bent(name, edits);
    let error = compile(&options, |_| {}).expect_err(why);
    fs::remove_dir_all(root).expect("cleanup");
    format!("{error:?}")
}

#[test]
fn an_fbx_skin_blend_shape_and_stack_reach_the_scene_tables() {
    let (root, mut options) = bent("bend.fbx", &[]);
    options.scope = "full".into();
    let result = compile(&options, |_| {}).expect("compile fbx");
    let flags = result["primitives"][0]["pages"][0]["geometry"]["flags"].as_u64();
    assert_eq!(
        flags.expect("a paged leaf") & 48,
        48,
        "skin and target paged"
    );
    let tables = tables_of(&options);
    let leaf = tables["nodes"]
        .as_array()
        .expect("nodes")
        .iter()
        .find(|n| n["name"] == "leaf");
    let skin = leaf.expect("the leaf")["skin"].as_u64().expect("skinned") as usize;
    let bone = tables["skins"][skin]["joints"][0].as_u64().expect("a bone") as usize;
    assert_eq!(tables["nodes"][bone]["name"], "stem");
    let clip = &tables["animations"][0];
    assert_eq!(clip["name"], "sway");
    let channel = clip["channels"]
        .as_array()
        .expect("channels")
        .iter()
        .find(|c| c["node"] == bone);
    let channel = channel.expect("the bone moves");
    assert_eq!(channel["path"], "translation");
    let values = channel["values"].as_array().expect("values");
    assert_eq!(
        values[values.len() - 3],
        json!(2.0),
        "two metres at the last key"
    );
    assert_eq!(
        channel["times"].as_array().expect("times").last(),
        Some(&json!(1.0))
    );
    fs::remove_dir_all(root).expect("cleanup");
}

#[test]
fn fbx_long_clip_preserves_end_and_nonunit_blend_weight() {
    let edits = [
        ("46186158000", "110846779200000"),
        ("DeformPercent: 0", "DeformPercent: 25"),
        ("a: 100\n", "a: 50\n"),
    ];
    let tables = compiled_tables("long.fbx", &edits, "long FBX with two source keys");
    assert_eq!(
        channel(&tables, "translation")["times"],
        json!([0.0, 2400.0])
    );
    assert_eq!(channel(&tables, "weights")["values"], json!([0.5, 0.5]));
}

#[test]
fn discontinuous_fbx_curves_are_refused_instead_of_smoothed() {
    let edits = [("24836", "24834")];
    let error = refusal(
        "step.fbx",
        &edits,
        "discontinuous motion must not be smoothed",
    );
    assert!(error.contains("IMPORT_UNSUPPORTED_ANIMATION"));
}

#[test]
fn unbound_fbx_skin_vertices_are_not_attached_to_the_first_bone() {
    let edits = [
        (
            "Indexes: *3 {\n\t\t\ta: 0,1,2",
            "Indexes: *2 {\n\t\t\ta: 0,1",
        ),
        (
            "Weights: *3 {\n\t\t\ta: 1,1,1",
            "Weights: *2 {\n\t\t\ta: 1,1",
        ),
    ];
    let error = refusal(
        "unbound.fbx",
        &edits,
        "unbound vertex must not inherit bone zero",
    );
    assert!(error.contains("unbound vertices"));
}

#[test]
fn rotating_fbx_skin_emits_quaternion_tracks_in_compiled_tables() {
    let edits = [
        ("Lcl Translation", "Lcl Rotation"),
        ("a: 0,2\n", "a: 0,720\n"),
    ];
    let tables = compiled_tables("rotation.fbx", &edits, "ordinary rotating skeletal clip");
    let rotation = channel(&tables, "rotation");
    assert!(rotation["times"].as_array().unwrap().len() > 24);
    assert!(rotation["values"]
        .as_array()
        .unwrap()
        .chunks(4)
        .any(|quaternion| quaternion[0].as_f64().unwrap().abs() > 0.9));
}

/// An FBX of one triangle whose mesh holds `sets` texture-coordinate layers, each shifted by its rank.
fn layered(sets: usize) -> String {
    let layer = |at: usize| {
        let shift = 0.125 * at as f32;
        format!(
            "\t\tLayerElementUV: {at} {{\n\t\t\tVersion: 101\n\t\t\tName: \"set{at}\"\n\t\t\tMappingInformationType: \"ByPolygonVertex\"\n\t\t\tReferenceInformationType: \"Direct\"\n\t\t\tUV: *6 {{\n\t\t\t\ta: {},{},{},{},{},{}\n\t\t\t}}\n\t\t}}\n",
            shift,
            shift,
            1.0 - shift,
            shift,
            shift,
            1.0 - shift
        )
    };
    let uv: String = (0..sets).map(layer).collect();
    let text = bend();
    // The first geometry, the leaf, takes the layers after its polygons.
    text.replacen(
        "\t\tGeometryVersion: 124\n",
        &format!("{uv}\t\tGeometryVersion: 124\n"),
        1,
    )
}

/// The texture sets the first page of the first primitive of `result` carries.
fn paged_sets(result: &Value) -> usize {
    let flags = result["primitives"][0]["pages"][0]["geometry"]["flags"].as_u64();
    let flags = flags.expect("a paged mesh") as u32;
    (trillion3d_page_codec::UV_FLAGS.iter())
        .filter(|&&flag| flags & flag != 0)
        .count()
}

#[test]
fn an_fbx_mesh_pays_for_the_coordinate_sets_it_holds_up_to_eight() {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    for sets in [8, 2] {
        options.source = root.join(format!("sets{sets}.fbx"));
        fs::write(&options.source, layered(sets)).unwrap();
        let result = compile(&options, |_| {}).expect("an FBX of coordinate sets");
        // A mesh pays for the sets it holds, never for the eight a page can carry.
        assert_eq!(paged_sets(&result), sets);
    }
    fs::remove_dir_all(root).unwrap();
}
