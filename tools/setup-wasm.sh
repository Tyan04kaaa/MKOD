#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(awk -F'"' '/^wasm-bindgen =/ {print substr($2,2)}' Cargo.toml)
rustup target add wasm32-unknown-unknown
if ! wasm-bindgen --version 2>/dev/null | grep -Fxq "wasm-bindgen $version"; then
  cargo install wasm-bindgen-cli --version "=$version" --locked
fi
