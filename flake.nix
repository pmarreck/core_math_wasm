{
  description = "Zig-built CORE-MATH WebAssembly library";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/78cc855faf4382e44b781c23bf9f456b924ef0e2";
  inputs.core-math = {
    url = "git+https://gitlab.inria.fr/core-math/core-math.git?rev=4531625f19bbc37c122cb3a6d3084c00db98a70a&shallow=1";
    flake = false;
  };
  outputs = { self, nixpkgs, core-math }: let
    systems = [ "x86_64-linux" ];
    each = f: nixpkgs.lib.genAttrs systems (system: f (import nixpkgs { inherit system; }));
    make = pkgs: let
      kernels = builtins.fromJSON (builtins.readFile ./kernels.json);
      mkModule = { profile ? "ReleaseFast", broken ? false }: pkgs.stdenvNoCC.mkDerivation {
        pname = "core-math-wasm${if broken then "-unfused-control" else ""}";
        version = "0.1.0";
        src = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions [ ./build.zig ./build.zig.zon ./kernels.json ./src ./tests/inventory.mjs ];
        };
        nativeBuildInputs = [ pkgs.zig_0_17 pkgs.nodejs pkgs.wabt ];
        strictDeps = true;
        dontConfigure = true;
        buildPhase = ''
          runHook preBuild
          export ZIG_GLOBAL_CACHE_DIR="$TMPDIR/zig-global"
          export ZIG_LOCAL_CACHE_DIR="$TMPDIR/zig-local"
          mkdir upstream
          ${nixpkgs.lib.concatMapStringsSep "\n" (k: ''
            mkdir -p "upstream/$(dirname '${k.source}')"
            cp '${core-math}/${k.source}' 'upstream/${k.source}'
          '') kernels}
          zig_jobs=()
          if [ "''${NIX_BUILD_CORES:-0}" -gt 0 ]; then zig_jobs=(-j"$NIX_BUILD_CORES"); fi
          zig build "''${zig_jobs[@]}" -Doptimize=${profile} -Dbroken-fma=${if broken then "true" else "false"} --prefix "$out"
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          mkdir -p "$out/lib" "$out/share/core-math/licenses"
          mv "$out/bin/core-math.wasm" "$out/lib/core-math.wasm"
          rmdir "$out/bin"
          cp kernels.json "$out/share/core-math/"
          cp '${core-math}/LICENSE' "$out/share/core-math/licenses/CORE-MATH.txt"
          ${nixpkgs.lib.concatMapStringsSep "\n" (k: ''
            cp '${core-math}/${k.source}' "$out/share/core-math/licenses/${k.symbol}.c"
          '') kernels}
          cp '${pkgs.zig_0_17.src}/LICENSE' "$out/share/core-math/licenses/Zig.txt"
          cp '${pkgs.zig_0_17}/lib/zig/libc/musl/COPYRIGHT' "$out/share/core-math/licenses/musl.txt"
          node tests/inventory.mjs '${core-math}' kernels.json "$out/share/core-math/upstream-inventory.json"
          wasm-validate "$out/lib/core-math.wasm"
          wasm2wat "$out/lib/core-math.wasm" > "$out/share/core-math/module.wat"
          cat > "$out/share/core-math/provenance.json" <<'EOF'
          ${builtins.toJSON {
            upstreamRevision = core-math.rev;
            upstreamNarHash = core-math.narHash;
            zig = pkgs.zig_0_17.version;
            inherit profile;
            target = "wasm32-freestanding";
            revision = if self ? rev then "r${toString self.revCount}-${builtins.substring 0 6 self.rev}" else "unavailable";
            commit = self.rev or null;
            dirty = !(self ? rev);
          }}
          EOF
          runHook postInstall
        '';
      };
      module = mkModule {};
      safe = mkModule { profile = "ReleaseSafe"; };
      broken = mkModule { broken = true; };
      oracle = pkgs.stdenv.mkDerivation {
        pname = "core-math-mpfr-oracle";
        version = "0.1.0";
        dontUnpack = true;
        buildInputs = [ pkgs.mpfr pkgs.gmp ];
        strictDeps = true;
        dontConfigure = true;
        buildPhase = "$CC -std=c11 -O2 -Wall -Wextra ${./tests/oracle.c} -lmpfr -lgmp -o oracle";
        installPhase = "mkdir -p $out/bin; cp oracle $out/bin/";
      };
      suite = pkgs.writeShellApplication {
        name = "test-suite";
        bashOptions = [ "nounset" "pipefail" ];
        runtimeInputs = [ pkgs.nodejs pkgs.wabt pkgs.wasmtime ];
        text = ''
          node '${self}/tests/run.mjs' '${module}' '${safe}' '${broken}' '${oracle}/bin/oracle' '${core-math}' || exit "$?"
        '';
      };
    in { inherit module safe broken oracle suite; };
  in {
    packages = each (pkgs: let p = make pkgs; in {
      default = p.module;
      safe = p.safe;
      test-suite = p.suite;
    });
    checks = each (pkgs: { complete = pkgs.runCommand "core-math-wasm-check" {} ''
      ${(make pkgs).suite}/bin/test-suite
      touch "$out"
    ''; });
    devShells = each (pkgs: { default = pkgs.mkShell {
      packages = [ pkgs.zig_0_17 pkgs.nodejs pkgs.mpfr pkgs.gmp pkgs.clang pkgs.wabt pkgs.wasmtime ];
    }; });
  };
}
