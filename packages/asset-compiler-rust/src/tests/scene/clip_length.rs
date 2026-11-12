//! A clip's length (`compiler/tables/motion/channels.rs`): glTF's, the last key of the channels a
//! reader does not ignore — so a channel `KHR_animation_pointer` targets, which the engine does not
//! play, lengthens no clip —; the export's channel of no node counted all the same, another
//! extension's key on its target too, one whose keys do not read told and left out of the length;
//! the events of a clip of no length, which no clock plays, told and left out.
use super::*;
use crate::tests::scene::motion_tables::push;

/// The tables a compilation of `options` published, and the warnings told on its `tables` step.
pub(super) fn tables_told(options: &Options) -> (Value, Vec<Value>) {
    let told = std::sync::Mutex::new(Vec::new());
    let result = compile(options, |event| {
        if event["phase"] == "tables" {
            let warnings = event["warnings"].as_array().cloned().unwrap_or_default();
            told.lock().expect("told").extend(warnings);
        }
    })
    .expect("compile");
    let directory = options.key_directory(result["key"].as_str().expect("key"));
    let tables = read_json(&directory.join("scene-tables.json"));
    (tables, told.into_inner().expect("told"))
}

/// The channel moving node 0 for a second (sampler 0).
fn moved() -> Value {
    json!({"sampler": 0, "target": {"node": 0, "path": "translation"}})
}

/// The fixture with a clip `fade` of channels `channels` and events `events`, its samplers reading
/// keys from 0 to 1 s moving a node (0), from 0 to 5 s (1), from 0 to infinity (2), and one key at
/// 0 moving a node (3): the tables, and the warnings of their step.
fn clip_with(channels: Value, events: Value) -> (PathBuf, Value, Vec<Value>) {
    let (root, mut options) = fixture();
    options.scope = "full".into();
    let mut bin = fs::read(options.source.join("mesh.bin")).expect("read bin");
    let mut gltf = read_gltf(&options);
    let second = push(&mut gltf, &mut bin, &[0.0, 1.0], "SCALAR", 2);
    let moves = push(&mut gltf, &mut bin, &[0.0; 6], "VEC3", 2);
    let five = push(&mut gltf, &mut bin, &[0.0, 5.0], "SCALAR", 2);
    let broken = push(&mut gltf, &mut bin, &[0.0, f32::INFINITY], "SCALAR", 2);
    let fades = push(&mut gltf, &mut bin, &[1.0, 0.0], "SCALAR", 2);
    let zero = push(&mut gltf, &mut bin, &[0.0], "SCALAR", 1);
    let still = push(&mut gltf, &mut bin, &[0.0; 3], "VEC3", 1);
    gltf["buffers"][0]["byteLength"] = json!(bin.len());
    fs::write(options.source.join("mesh.bin"), &bin).expect("write bin");
    let samplers = json!([{"input": second, "output": moves}, {"input": five, "output": fades},
        {"input": broken, "output": fades}, {"input": zero, "output": still}]);
    gltf["extensionsUsed"] = json!(["KHR_animation_pointer"]);
    gltf["animations"] = json!([{"name": "fade", "samplers": samplers, "channels": channels,
        "extras": {"events": events}}]);
    write_gltf(&options, &gltf, Some(&bin));
    let (tables, told) = tables_told(&options);
    (root, tables, told)
}

// A material's value animated for five seconds through `KHR_animation_pointer` beside a node moved
// for one: the clip is one second long, its event at three seconds moved onto that end — the
// pointer's five seconds count in no length.
#[test]
fn a_channel_an_extension_targets_lengthens_no_clip() {
    let pointer = json!({"sampler": 1, "target": {"path": "pointer",
        "extensions": {"KHR_animation_pointer": {"pointer": "/materials/0/emissiveFactor"}}}});
    let events = json!([{"name": "faded", "time": 3}]);
    let (root, tables, told) = clip_with(json!([moved(), pointer]), events);
    let fade = &tables["animations"][0];
    assert!(
        fade.get("length").is_none(),
        "as long as its node's channel: {fade}"
    );
    assert_eq!(fade["events"], json!([{"name": "faded", "time": 1.0}]));
    assert_eq!(
        fade["channels"].as_array().map(Vec::len),
        Some(1),
        "the node's channel"
    );
    assert_eq!(told, Vec::<Value>::new(), "nothing to tell");
    fs::remove_dir_all(root).expect("cleanup");
}

// The export's channel of no node holds a clip's length (5 s here); one whose key times do not read
// is left out of it and told, by the animation and the channel's rank.
#[test]
fn a_channel_of_no_node_whose_keys_do_not_read_is_told_and_left_out_of_the_length() {
    let held = json!({"sampler": 1, "target": {"path": "translation"}});
    let broken = json!({"sampler": 2, "target": {"path": "translation"}});
    let (root, tables, told) = clip_with(json!([moved(), held]), json!([]));
    assert_eq!(
        tables["animations"][0]["length"],
        json!(5.0),
        "the export's length"
    );
    assert!(told.is_empty(), "{told:?}");
    fs::remove_dir_all(root).expect("cleanup");
    let (root, tables, told) = clip_with(json!([moved(), broken]), json!([]));
    assert!(tables["animations"][0].get("length").is_none());
    let message = told[0]["message"].as_str().unwrap_or_default();
    assert_eq!(
        (told.len(), &told[0]["code"], &told[0]["animation"]),
        (1, &json!("ANIMATION_LENGTH_IGNORED"), &json!(0)),
        "{told:?}"
    );
    assert!(
        message.starts_with("animation 0 (\"fade\"): channels[1] of no node does not read ("),
        "{message}"
    );
    fs::remove_dir_all(root).expect("cleanup");
}

// A channel of no node whose target holds another extension's key than the animation pointer's —
// a vendor's — names no target the engine reads: it holds the clip's length (5 s) as the export's
// channel does.
#[test]
fn a_channel_of_no_node_another_extension_marks_holds_the_length() {
    let other = json!({"sampler": 1, "target": {"path": "translation",
        "extensions": {"EXT_other": {}}}});
    let (root, tables, told) = clip_with(json!([moved(), other]), json!([]));
    assert_eq!(tables["animations"][0]["length"], json!(5.0), "{told:?}");
    fs::remove_dir_all(root).expect("cleanup");
}

// A clip of no length — its keys all at 0, a pose — plays no clock: its events, which no move would
// tell, are left out and told, none tabled at 0.
#[test]
fn the_events_of_a_clip_of_no_length_are_told_and_left_out() {
    let still = json!({"sampler": 3, "target": {"node": 0, "path": "translation"}});
    let events = json!([{"name": "land", "time": 1}]);
    let (root, tables, told) = clip_with(json!([still]), events);
    assert!(
        tables["animations"][0].get("events").is_none(),
        "none tabled"
    );
    let messages: Vec<&Value> = told.iter().map(|warning| &warning["message"]).collect();
    assert_eq!(
        messages,
        [&json!(
            "animation 0 (\"fade\"): extras.events lies on a clip of no length: left out"
        )]
    );
    fs::remove_dir_all(root).expect("cleanup");
}
