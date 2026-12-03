//! What a world holds of its models under the job's RAM budget.
use super::*;

// Behaviour: what a world holds of its models stays under the job's RAM budget, as one model's
// decoding does: the model that takes it over refuses the job, naming the actor.
#[test]
fn a_world_over_the_budget_is_refused() {
    let dir = scratch("world", "budget");
    models(&dir);
    let source = world(
        &dir,
        json!([{"id":"c","source":"Models/Chair/chair.gltf"},
        {"id":"t","source":"Models/Table/table.gltf"}]),
    );
    let cache = scratch("world", "budget-cache");
    let within = |budget| crate::tests::formats::prepared_within("world", &source, &cache, budget);
    assert!(within(96).is_ok(), "two models of 48 bytes fit 96");
    let (code, message) = within(95).err().expect("one byte short");
    assert_eq!(code, "RAM_ADMISSION_BUDGET_EXCEEDED");
    assert!(
        message.contains("\"t\"") && message.contains("table.gltf"),
        "{message}"
    );
    clean([dir, cache]);
}

// Behaviour: a compressed model decodes within what the models placed before it leave of the
// job's budget: its expansion is refused there, before it is paid, naming the actor.
#[test]
fn a_compressed_model_decodes_within_what_is_left() {
    let dir = scratch("world", "left");
    models(&dir);
    let boxes = golden_dir("gltf/compressed-box");
    fs::create_dir_all(dir.join("Models/Box")).expect("directory");
    for file in ["Box.gltf", "Box.bin"] {
        fs::copy(boxes.join(file), dir.join("Models/Box").join(file)).expect("copy");
    }
    let cache = scratch("world", "left-cache");
    let within = |actors: Value, budget| {
        let source = world(&dir, actors);
        crate::tests::formats::prepared_within("world", &source, &cache, budget)
    };
    let alone = json!([{"id":"box","source":"Models/Box/Box.gltf"}]);
    // The least budget the box decodes within, alone.
    let (mut low, mut high) = (0, 1 << 24);
    while low < high {
        let mid = (low + high) / 2;
        match within(alone.clone(), mid) {
            Ok(_) => high = mid,
            Err(_) => low = mid + 1,
        }
    }
    let after = json!([{"id":"t","source":"Models/Table/table.gltf"},
        {"id":"box","source":"Models/Box/Box.gltf"}]);
    let (code, message) = within(after, low)
        .err()
        .expect("the table's bytes are taken");
    assert_eq!(code, "RAM_ADMISSION_BUDGET_EXCEEDED");
    // Refused at its decoding, not once its bytes are held (`within_budget`'s "models hold").
    assert!(
        message.contains("\"box\"") && message.contains("Decode limit"),
        "{message}"
    );
    clean([dir, cache]);
}
