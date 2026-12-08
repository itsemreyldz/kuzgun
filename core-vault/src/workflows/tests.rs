use super::*;

fn flow(id: &str, name: &str) -> Workflow {
    Workflow { id: id.into(), name: name.into(), steps: vec![Step { kind: StepKind::Open, value: "https://a.example/".into(), extra: String::new() }] }
}

#[test]
fn saves_replaces_and_removes() {
    let mut data = VaultData::default();
    save(&mut data, flow("a", " Fiyat ")).unwrap();
    save(&mut data, flow("a", "Stok")).unwrap();
    assert_eq!(data.workflows.len(), 1);
    assert_eq!(data.workflows[0].name, "Stok");
    assert_eq!(serde_json::to_value(&data.workflows[0].steps[0]).unwrap()["kind"], "open");
    remove(&mut data, "a");
    assert!(data.workflows.is_empty());
}

#[test]
fn refuses_what_does_not_fit_instead_of_cutting_it() {
    let mut data = VaultData::default();
    assert!(save(&mut data, flow("a b", "x")).is_err());
    assert!(save(&mut data, flow("a", "  ")).is_err());
    let mut long = flow("a", "x");
    long.steps[0].extra = "y".repeat(MAX_VALUE + 1);
    assert!(save(&mut data, long).is_err());
    let mut many = flow("a", "x");
    many.steps = vec![Step::default(); MAX_STEPS + 1];
    assert!(save(&mut data, many).is_err());
    for i in 0..MAX_WORKFLOWS {
        save(&mut data, flow(&i.to_string(), "x")).unwrap();
    }
    assert!(save(&mut data, flow("one-more", "x")).is_err());
}
