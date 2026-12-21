{
  description = "Published CORE-MATH Wasm interactive README";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/78cc855faf4382e44b781c23bf9f456b924ef0e2";
  outputs = {self, nixpkgs}: let
    pkgs = nixpkgs.legacyPackages.x86_64-linux;
  in {
    checks.x86_64-linux.complete = pkgs.runCommand "verify-core-math-pages" {
      nativeBuildInputs = [ pkgs.nodejs pkgs.wabt ];
    } ''
      cd ${self}
      sha256sum --check --quiet manifest.sha256
      wasm-validate core-math.wasm
      wasm-validate full.wasm
      wasm-validate directed.wasm
      node --check elm.min.js
      node --check command-worker.mjs
      node --check app.mjs
      node --check terminal.mjs
      node --check ghostty.mjs
      node --check worker.mjs
      node verify.mjs .
      node verify-cli.mjs . --browser
      touch "$out"
    '';
  };
}
