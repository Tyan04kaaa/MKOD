#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --locked --release --lib --target wasm32-unknown-unknown
mkdir -p dist
wasm-bindgen --target web --no-typescript --out-dir dist target/wasm32-unknown-unknown/release/mkod.wasm
cp ui/* dist/
touch dist/.nojekyll
