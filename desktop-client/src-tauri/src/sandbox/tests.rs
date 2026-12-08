use super::*;

fn js(code: &str, input: &str) -> Result<String, Failure> {
    run_js(code, input)
}

#[test]
fn a_tool_gets_its_input_and_gives_text_back() {
    let code = "function run(input) { return input.name.toUpperCase() + '!' }";
    assert_eq!(js(code, r#"{"name":"kuzgun"}"#).unwrap(), "KUZGUN!");
    assert_eq!(js("function run() { return { a: 1 } }", "{}").unwrap(), "{\n  \"a\": 1\n}");
    assert_eq!(js("const run = (i) => String(i.n * 2)", r#"{"n":21}"#).unwrap(), "42");
}

#[test]
fn nothing_of_the_computer_or_the_network_is_there() {
    let code = "function run() { return ['fetch','XMLHttpRequest','WebSocket','require','process','window','document','os','std','__TAURI__','__TAURI_INTERNALS__']
        .filter((name) => typeof globalThis[name] !== 'undefined').join(',') }";
    assert_eq!(js(code, "{}").unwrap(), "");
    assert!(js("import * as os from 'os'; function run() { return 1 }", "{}").is_err());
}

#[test]
fn endless_work_is_stopped() {
    let started = std::time::Instant::now();
    assert_eq!(js("function run() { for (;;) {} }", "{}"), Err(Failure::Timeout));
    // Catching the stop does not keep it going.
    assert_eq!(js("function run() { for (;;) { try { for (;;) {} } catch {} } }", "{}"), Err(Failure::Timeout));
    assert_eq!(js("for (;;) {} function run() {}", "{}"), Err(Failure::Timeout));
    assert!(started.elapsed() < TIME_LIMIT * 5);
}

#[test]
fn hunger_for_memory_and_depth_is_stopped() {
    let greedy = "function run() { const all = []; for (;;) all.push(new Array(100000).fill('x')) }";
    assert!(matches!(js(greedy, "{}"), Err(Failure::Memory | Failure::Timeout)));
    assert!(matches!(js("function run() { const down = () => down(); return down() }", "{}"), Err(Failure::Error(_))));
    assert_eq!(js("function run() { return 'x'.repeat(300000) }", "{}"), Err(Failure::TooMuchOutput));
}

#[test]
fn mistakes_come_back_as_words() {
    assert_eq!(js("function run() { throw new Error('olmadı') }", "{}"), Err(Failure::Error("olmadı".into())));
    assert!(matches!(js("const x = 1", "{}"), Err(Failure::Error(_))));
    assert!(matches!(js("function run( {", "{}"), Err(Failure::Error(_))));
    assert!(matches!(js("async function run() { return 1 }", "{}"), Err(Failure::Error(_))));
}

/// Answers with its input, between square brackets.
const ECHO: &str = r#"(module
  (memory (export "memory") 2)
  (func (export "alloc") (param i32) (result i32) (i32.const 1024))
  (func (export "run") (param $at i32) (param $len i32) (result i64)
    (i32.store8 (i32.const 40000) (i32.const 91))
    (memory.copy (i32.const 40001) (local.get $at) (local.get $len))
    (i32.store8 (i32.add (i32.const 40001) (local.get $len)) (i32.const 93))
    (i64.or
      (i64.shl (i64.const 40000) (i64.const 32))
      (i64.extend_i32_u (i32.add (local.get $len) (i32.const 2))))))"#;

fn wasm(text: &str) -> Vec<u8> {
    wat::parse_str(text).unwrap()
}

#[test]
fn a_wasm_tool_reads_and_writes_its_own_memory() {
    assert_eq!(run_wasm(&wasm(ECHO), "{\"a\":1}").unwrap(), "[{\"a\":1}]");
}

#[test]
fn a_wasm_tool_cannot_import_spin_grow_or_point_outside() {
    let importing = r#"(module (import "env" "read_file" (func)) (memory (export "memory") 1))"#;
    assert!(matches!(run_wasm(&wasm(importing), "{}"), Err(Failure::Error(_))));

    let spinning = r#"(module (memory (export "memory") 1)
      (func (export "alloc") (param i32) (result i32) (i32.const 0))
      (func (export "run") (param i32 i32) (result i64) (loop $l (br $l)) (i64.const 0)))"#;
    assert_eq!(run_wasm(&wasm(spinning), "{}"), Err(Failure::Timeout));

    let hoarding = r#"(module (memory (export "memory") 4000)
      (func (export "alloc") (param i32) (result i32) (i32.const 0))
      (func (export "run") (param i32 i32) (result i64) (i64.const 0)))"#;
    assert!(run_wasm(&wasm(hoarding), "{}").is_err());

    let lying = r#"(module (memory (export "memory") 1)
      (func (export "alloc") (param i32) (result i32) (i32.const 0))
      (func (export "run") (param i32 i32) (result i64) (i64.const 0xffff0000000000ff)))"#;
    assert!(matches!(run_wasm(&wasm(lying), "{}"), Err(Failure::Error(_))));
    assert!(matches!(run_wasm(b"not a module", "{}"), Err(Failure::Error(_))));
}
