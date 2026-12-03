//! An object's HLOD settings set by the job rather than by its node (`objectSettings`): a rule
//! naming one node by its rank (`match.index`) gives it what its node's `extras` would, without
//! touching the source — the world's HLOD the same bytes either way —, and a scene-wide setting
//! reaches every object.
//!
//! Provenance: the synthetic grid world of `partition.rs`, the fixture triangle placed 6 × 6
//! times, under the simple form's two levels (`hlod/options/simple.rs`): instanced, then merged.
use super::world_roots::grid_gltf;
use super::*;
use crate::hlod::chain::{WORLD_ROOTS_BIN, WORLD_ROOTS_FILE};

/// The world's HLOD table and payload, by their hashes, and its import report's counts by code.
type Told = ([String; 2], Value);

/// The grid world, node 0's `extras` set to `extras`, compiled whole under two levels of HLOD with
/// the object settings `objects`: the world's HLOD by its hashes, or the compile's refusal.
fn world_hlod(extras: Value, objects: Option<Value>) -> std::result::Result<[String; 2], String> {
    told_hlod(extras, objects).map(|(hashes, _)| hashes)
}

/// `world_hlod`, with what the import report the job tells counts (`unsupported`).
fn told_hlod(extras: Value, objects: Option<Value>) -> std::result::Result<Told, String> {
    let (_root, mut options) = fixture();
    let mut gltf = grid_gltf(&options, 6);
    gltf["nodes"][0]["extras"] = extras;
    write_gltf(&options, &gltf, None);
    options.scope = "full".into();
    options.hlod = crate::Hlod::read(Some(&json!({"levels": 2})));
    options.object_settings = crate::ObjectSettings::read(objects.as_ref());
    let told = std::sync::Mutex::new(Value::Null);
    let import = |event: Value| {
        if event["phase"] == "import" {
            *told.lock().expect("the report") = event["unsupported"].clone();
        }
    };
    let result = compile(&options, import).map_err(|e| e.message)?;
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let hashes = [WORLD_ROOTS_FILE, WORLD_ROOTS_BIN]
        .map(|file| hash(&fs::read(directory.join(file)).expect(file)));
    Ok((hashes, told.into_inner().expect("the report")))
}

/// The object settings that set `setting` for node 0 alone, by its rank.
fn by_rank(setting: &str, value: bool) -> Option<Value> {
    Some(json!({"objects": [{"match": {"index": 0}, setting: value}]}))
}

// Behaviour: an object standing as itself, or kept out of the HLOD, builds the same world's HLOD
// whether its node's `extras` says so or a rule naming its rank does; without either, another.
#[test]
fn a_rule_by_rank_sets_what_the_node_would_and_builds_the_same_hlod() {
    let plain = world_hlod(json!({}), None).expect("compiles");
    for setting in [HLOD_INSTANCE_MARK, HLOD_INCLUDE_MARK] {
        let value = setting == HLOD_INSTANCE_MARK;
        let marked = world_hlod(json!({ setting: value }), None).expect("compiles");
        let ruled = world_hlod(json!({}), by_rank(setting, value)).expect("compiles");
        assert_eq!(
            ruled, marked,
            "{setting}: the rule builds what the mark builds"
        );
        assert_ne!(
            ruled, plain,
            "{setting}: and the setting changes the world's HLOD"
        );
    }
}

// Behaviour: a rule wins over the node's own mark, and the scene's setting reaches every object:
// no object taking a layer, the HLOD is refused by name.
#[test]
fn a_rule_wins_over_the_mark_and_the_scene_setting_reaches_every_object() {
    let plain = world_hlod(json!({}), None).expect("compiles");
    let overruled = world_hlod(
        json!({ HLOD_INCLUDE_MARK: false }),
        by_rank(HLOD_INCLUDE_MARK, true),
    );
    assert_eq!(overruled.expect("compiles"), plain);
    let none = world_hlod(json!({}), Some(json!({ HLOD_INCLUDE_MARK: false })));
    let refusal = none.expect_err("no object takes a layer");
    assert!(
        refusal.contains("assigns no placed object a layer"),
        "{refusal}"
    );
}

// Behaviour: a mark naming no layer of the job stops nothing: its object takes the layer the rest
// gives it, the default here, building the HLOD it builds unmarked, and the import report tells
// the mark dropped.
#[test]
fn a_mark_naming_no_layer_is_dropped_and_told() {
    let (plain, _) = told_hlod(json!({}), None).expect("compiles");
    let (marked, told) = told_hlod(json!({ HLOD_MARK: "nowhere" }), None).expect("compiles");
    assert_eq!(marked, plain, "the default layer's HLOD");
    assert_eq!(told["hlod-mark-dropped"], json!(1), "{told}");
}
