#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
cargo build --locked --release --lib --target wasm32-unknown-unknown
mkdir -p dist
wasm-bindgen --target web --no-typescript --out-dir dist target/wasm32-unknown-unknown/release/mkod.wasm
cp ui/* dist/
# Keep the JS and the Rust snapshot format together across cached Pages updates.
revision=$(sha256sum dist/{app.js,boards.js,library.js,art.js,geometry.js,glb.js,bridge.js,icons.js,switches.js,keycodes.js,style.css,mkod.js,mkod_bg.wasm} | sha256sum | cut -c1-12)
sed -i -E "s/(app.js|style.css)/\1?v=$revision/g" dist/index.html
sed -i -E "s@(\./(boards|bridge|library|icons|art|glb|geometry|switches|keycodes)\.js)@\1?v=$revision@g" dist/app.js dist/boards.js dist/art.js dist/glb.js
sed -i "s|./mkod.js|./mkod.js?v=$revision|" dist/bridge.js
sed -i "s|mkod_bg.wasm|mkod_bg.wasm?v=$revision|" dist/mkod.js
touch dist/.nojekyll
