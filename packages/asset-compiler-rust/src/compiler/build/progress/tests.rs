//! The bar a job's events carry through its HLOD actors.
use super::*;
use std::sync::Mutex;

/// The ratios `with_ratio` gives `events`, in order, for a job that `builds_hlod` or not.
fn ratios(builds_hlod: bool, events: &[Value]) -> Vec<f64> {
    let seen = Mutex::new(Vec::new());
    let progress = with_ratio(
        |event: Value| seen.lock().unwrap().push(event["ratio"].as_f64().unwrap()),
        builds_hlod,
    );
    events.iter().cloned().for_each(&progress);
    drop(progress);
    seen.into_inner().unwrap()
}

/// The events of a job: its import, its lights, its HLOD's start and three of its five cells'
/// jobs ended, the first weighing four tenths of its work, and its prune.
fn events() -> Vec<Value> {
    let cell = |completed: u64, work: u64| {
        json!({"phase": "hlod", "completed": completed, "total": 5, "workCompleted": work,
            "workTotal": 10})
    };
    vec![
        json!({"phase": "import", "primitives": 2}),
        json!({"phase": "lights", "completed": 1, "total": 1}),
        cell(0, 0),
        cell(1, 4),
        cell(2, 7),
        cell(3, 9),
        json!({"phase": "prune"}),
    ]
}

// Behaviour: a job building an HLOD draws everything before it within the bar's first 0.3 and
// its cells' jobs from there to 0.989, each by its share of their work, not by their count; a job
// building none keeps the bar it had, its actors' band 0.98 to 0.989.
#[test]
fn the_hlod_actors_move_the_bar_by_their_share_of_the_work() {
    let hlod = ratios(true, &events());
    assert_eq!(hlod, [0.107, 0.3, 0.3, 0.576, 0.782, 0.92, 0.99]);
    let none = ratios(false, &events());
    assert_eq!(none, [0.35, 0.98, 0.98, 0.984, 0.986, 0.988, 0.99]);
}
