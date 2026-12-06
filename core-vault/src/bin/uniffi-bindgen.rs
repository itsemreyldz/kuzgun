//! `cargo run -p core-vault --features bindgen --bin uniffi-bindgen -- generate …`
//! produces the Kotlin and Swift bindings for the `ffi` module.
fn main() {
    uniffi::uniffi_bindgen_main()
}
