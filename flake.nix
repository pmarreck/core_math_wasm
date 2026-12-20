{
  description = "Zig-built CORE-MATH WebAssembly library";
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/78cc855faf4382e44b781c23bf9f456b924ef0e2";
  inputs.core-math = {
    url = "git+https://gitlab.inria.fr/core-math/core-math.git?rev=2c5c3189da16e4942e4ccbb6dd35abc46a6abc8a&shallow=1";
    flake = false;
  };
  inputs.profiling = {
    url = "github:pmarreck/performance_profiling/ecf713b81a74a51f76719bf9debc44fe23a0b331";
    inputs.nixpkgs.follows = "nixpkgs";
  };
  outputs = { self, nixpkgs, core-math, profiling }: let
    systems = [ "x86_64-linux" ];
    each = f: nixpkgs.lib.genAttrs systems (system: f (import nixpkgs { inherit system; }));
    wasm = pkgs: let
      version = "0.1.0";
      formatLibc = pkgs.pkgsCross.wasi32.wasilibc;
      kernels = builtins.fromJSON (builtins.readFile ./kernels.json);
      bySymbol = builtins.listToAttrs (map (k: { name = k.symbol; value = k; }) kernels);
      linkClosure = symbols: map (entry: bySymbol.${entry.key}) (builtins.genericClosure {
        startSet = map (key: { inherit key; }) symbols;
        operator = entry: map (key: { inherit key; }) (bySymbol.${entry.key}.wasmDependencies or []);
      });
      mkModule = { profile ? "ReleaseFast", broken ? false, lang ? false, simd ? false, packing ? "short", roundingGuards ? false, selection ? null, cRounding ? false, floatStacks ? "full", directArithmetic ? "all", preset ? null, contentAddressed ? false }: let
        selected = if selection == null then kernels else map (symbol: bySymbol.${symbol}) selection;
        linked = if selection == null then kernels else linkClosure selection;
        pname = "core-math-wasm${if lang && cRounding then "-batch-c-rounding" else if cRounding then "-c-rounding" else if broken then "-unfused-control" else if simd then "-batch-simd" else if lang then "-batch" else ""}${pkgs.lib.optionalString (selection != null && (lang || !cRounding)) "-selected"}${pkgs.lib.optionalString (simd && packing != "short") "-packing-${packing}"}${pkgs.lib.optionalString roundingGuards "-rounding-guard-control"}";
        src = pkgs.lib.fileset.toSource {
          root = ./.;
          fileset = pkgs.lib.fileset.unions ([ ./LICENSE ./build.zig ./build.zig.zon ./kernels.json ./batch-exports.json ./tests/inventory.mjs ./tests/selected-exports.mjs ./tests/scalar-arithmetic.mjs ./src/wasm ./src/atan2-fallback.zig ./src/sincos.zig ]
            ++ (if lang then [ ./src/batch-root.zig ./src/batch ./host ] else [ ./src/root.zig ./src/directed-root.zig ./src/batch/short-float.zig ./src/batch/bfloat.zig ./src/batch/wide-float.zig ./src/batch/wide-arithmetic.zig ./host/scalar.mjs ./host/scalar.d.mts ]));
        };
        finishPackage = ''
          cat > "$out/share/core-math/provenance.json" <<'EOF'
          ${builtins.toJSON {
            upstreamRevision = core-math.rev;
            upstreamNarHash = core-math.narHash;
            zig = pkgs.zig_0_17.version;
            inherit profile;
            batching = lang;
            batchPreset = if !lang then null else if preset != null then preset else if selection == null then "deluxe" else "custom";
            worthFloatStacks = if !lang then null else [ "f64" ] ++ pkgs.lib.optional (floatStacks != "f64") "f32"
              ++ pkgs.lib.optionals (floatStacks == "full") [ "b16" "bf16" "b80" "b128" ];
            inherit directArithmetic;
            formattingLibc = if lang then formatLibc.version else null;
            inherit cRounding;
            simd128 = simd;
            expressionPacking = if simd && lang then packing else "none";
            target = "wasm32-freestanding";
            selectedKernels = if selection == null then null else selection;
            linkedKernels = if selection == null then null else map (k: k.symbol) linked;
            revision = if self ? rev && self ? revCount then "r${toString self.revCount}-${builtins.substring 0 6 self.rev}" else "unavailable";
            commit = self.rev or null;
            dirty = !(self ? rev);
          }}
          EOF
          ${pkgs.lib.optionalString (selection != null) ''node '${src}/tests/selected-exports.mjs' "$out" '${src}/batch-exports.json' ''}
        '';
        package = if !contentAddressed then pkgs.lib.id else payload:
          # Keep the Git revision out of the compiled payload's content hash.
          pkgs.runCommand "${pname}-${version}" {
            nativeBuildInputs = pkgs.lib.optional (selection != null) pkgs.nodejs;
          } ''
            mkdir -p "$out"
            cp -R --preserve=mode '${payload}/.' "$out"
            chmod u+w "$out/share/core-math"
            ${finishPackage}
          '';
      in package (pkgs.stdenvNoCC.mkDerivation ({
        pname = if contentAddressed then "${pname}-payload" else pname;
        inherit version src;
        nativeBuildInputs = [ pkgs.zig_0_17 pkgs.nodejs pkgs.wabt ];
        strictDeps = true;
        dontConfigure = true;
        buildPhase = ''
          runHook preBuild
          export ZIG_GLOBAL_CACHE_DIR="$TMPDIR/zig-global"
          export ZIG_LOCAL_CACHE_DIR="$TMPDIR/zig-local"
          mkdir upstream
          ${pkgs.lib.optionalString lang ''
            ln -s '${formatLibc}/lib/wasm32-wasip1' format-libc
          ''}
          cat > selected-kernels.json <<'EOF'
          ${builtins.toJSON selected}
          EOF
          cat > linked-kernels.json <<'EOF'
          ${builtins.toJSON linked}
          EOF
          ${nixpkgs.lib.concatMapStringsSep "\n" (k: let copySource = file: ''
            mkdir -p "upstream/$(dirname '${file}')"
            cp '${core-math}/${file}' 'upstream/${file}'
          ''; in nixpkgs.lib.concatMapStringsSep "\n" copySource ([ k.source ] ++ (k.headers or []))
            + nixpkgs.lib.optionalString (k ? wasmPatch) ''
            patch --batch --fuzz=0 -p1 < '${k.wasmPatch}'
          '') linked}
          ${pkgs.lib.optionalString cRounding ''
            mkdir directed
            ${pkgs.lib.concatMapStringsSep "\n" (k: ''
              zig cc -target wasm32-freestanding -O2 -g0 -ffp-model=strict \
                -frounding-math -ffp-contract=off -Xclang -fexperimental-strict-floating-point \
                -DCORE_MATH_WASM_DYNAMIC_ROUNDING -Isrc/wasm/nearest-env \
                -S -emit-llvm 'upstream/${k.source}' -o 'directed/${k.symbol}.input.ll'
              node src/wasm/lower-rounding.mjs 'directed/${k.symbol}.input.ll' 'directed/${k.symbol}.ll'
            '') (builtins.filter (k: k.precision == "binary32") linked)}
          ''}
          zig_jobs=()
          if [ "''${NIX_BUILD_CORES:-0}" -gt 0 ]; then zig_jobs=(-j"$NIX_BUILD_CORES"); fi
          zig build "''${zig_jobs[@]}" -Doptimize=${profile} -Dbroken-fma=${if broken then "true" else "false"} \
            -Dbatch=${if lang then "true" else "false"} -Dsimd=${if simd then "true" else "false"} \
            ${pkgs.lib.optionalString (floatStacks != "full") "-Dfloat-stacks=${floatStacks}"} \
            ${pkgs.lib.optionalString (directArithmetic == "stacks") "-Dstack-arithmetic=true"} \
            ${pkgs.lib.optionalString (selection != null) "-Dselected-scalar=true"} \
            ${pkgs.lib.optionalString roundingGuards "-Drounding-guard-control=true"} \
            ${pkgs.lib.optionalString cRounding "-Dc-rounding=true"} \
            -Dpacking=${packing} --prefix "$out"
          runHook postBuild
        '';
        installPhase = ''
          runHook preInstall
          mkdir -p "$out/lib" "$out/share/core-math/licenses"
          mv "$out/bin/core-math.wasm" "$out/lib/core-math.wasm"
          rmdir "$out/bin"
          cp selected-kernels.json "$out/share/core-math/kernels.json"
          cp LICENSE "$out/share/core-math/licenses/core-math-wasm.txt"
          ${if lang then ''cp host/*.mjs host/*.d.mts "$out/share/core-math/"'' else ''cp host/scalar.mjs host/scalar.d.mts "$out/share/core-math/"''}
          cp '${core-math}/LICENSE' "$out/share/core-math/licenses/CORE-MATH.txt"
          ${nixpkgs.lib.concatMapStringsSep "\n" (k: ''
            cp '${core-math}/${k.source}' "$out/share/core-math/licenses/${k.symbol}.c"
            ${nixpkgs.lib.concatMapStringsSep "\n" (header: ''
              cp '${core-math}/${header}' "$out/share/core-math/licenses/${k.symbol}-${baseNameOf header}"
            '') (k.headers or [])}
            ${nixpkgs.lib.optionalString (k ? wasmPatch) ''
              cp '${k.wasmPatch}' "$out/share/core-math/licenses/${k.symbol}-wasm.patch"
            ''}
          '') linked}
          cp '${pkgs.zig_0_17.src}/LICENSE' "$out/share/core-math/licenses/Zig.txt"
          cp '${pkgs.zig_0_17}/lib/zig/libc/musl/COPYRIGHT' "$out/share/core-math/licenses/musl.txt"
          ${pkgs.lib.optionalString lang ''
            mkdir "$out/share/core-math/licenses/wasi-libc"
            cp '${formatLibc.src}'/LICENSE* "$out/share/core-math/licenses/wasi-libc/"
            cp '${formatLibc.src}/libc-top-half/musl/COPYRIGHT' "$out/share/core-math/licenses/wasi-libc/musl-COPYRIGHT"
          ''}
          node tests/inventory.mjs '${core-math}' selected-kernels.json "$out/share/core-math/upstream-inventory.json" kernels.json
          wasm-validate "$out/lib/core-math.wasm"
          wasm2wat "$out/lib/core-math.wasm" > "$out/share/core-math/module.wat"
          ${pkgs.lib.optionalString (!contentAddressed) finishPackage}
          runHook postInstall
        '';
      } // pkgs.lib.optionalAttrs contentAddressed {
        __contentAddressed = true;
        outputHashMode = "recursive";
        outputHashAlgo = "sha256";
      }));
      selectSymbols = symbols: let
        selection = pkgs.lib.sort builtins.lessThan symbols;
        unknown = builtins.filter (symbol: !(builtins.hasAttr symbol bySymbol)) selection;
      in
        assert pkgs.lib.assertMsg (builtins.isList symbols && symbols != [] && pkgs.lib.all builtins.isString symbols) "expected a nonempty list of kernel symbols";
        assert pkgs.lib.assertMsg (pkgs.lib.unique selection == selection) "kernel symbols must be unique";
        assert pkgs.lib.assertMsg (unknown == []) "unknown kernels: ${pkgs.lib.concatStringsSep ", " unknown}";
        selection;
      validateProfile = profile:
        assert pkgs.lib.assertMsg (builtins.elem profile [ "ReleaseFast" "ReleaseSafe" ]) "profile must be ReleaseFast or ReleaseSafe";
        profile;
      mkScalar = { symbols, profile ? "ReleaseFast" }:
        mkModule { profile = validateProfile profile; selection = selectSymbols symbols; };
      worldKernels = [ "asin" "atan" "atan2" "cbrt" "cos" "exp" "expm1" "hypot" "pow" "sin" "sincos" "tanh" ];
      geometryKernels = worldKernels ++ [ "acos" "log" "log2" "log10" "tan" ];
      mkBatch = { symbols ? null, profile ? "ReleaseFast", simd ? true, cRounding ? false, preset ? null, directArithmetic ? "all" }:
        assert pkgs.lib.assertMsg (builtins.elem preset [ null "3d-essentials" "3d-world" "deluxe" ]) "unknown Worth preset";
        assert pkgs.lib.assertMsg (preset == null || symbols == null) "choose either a Worth preset or explicit symbols";
        assert pkgs.lib.assertMsg (preset != "3d-world" || !cRounding) "3d-world only supports the f64 float stack";
        assert pkgs.lib.assertMsg (builtins.elem directArithmetic [ "all" "stacks" ]) "directArithmetic must be all or stacks";
        mkModule {
          lang = true;
          inherit simd cRounding preset directArithmetic;
          profile = validateProfile profile;
          floatStacks = if preset == "3d-world" then "f64" else if preset == "3d-essentials" then "standard" else "full";
          selection = if preset == "3d-world" then selectSymbols (map (name: "cr_${name}") worldKernels)
          else if preset == "3d-essentials" then
            selectSymbols (builtins.concatMap (name: [ "cr_${name}" "cr_${name}f" ]) geometryKernels)
          else if symbols == null then null else selectSymbols symbols;
        };
    in { inherit version kernels mkModule mkScalar mkBatch; };
    make = pkgs: { contentAddressedScalar ? false }: let
      inherit (wasm pkgs) version kernels mkModule mkScalar mkBatch;
      module = mkModule { contentAddressed = contentAddressedScalar; };
      safe = mkModule { profile = "ReleaseSafe"; };
      broken = mkModule { broken = true; };
      language = mkModule { lang = true; };
      languageSafe = mkModule { lang = true; profile = "ReleaseSafe"; };
      languageSimd = mkModule { lang = true; simd = true; };
      language3d = mkBatch { preset = "3d-essentials"; simd = false; };
      language3dSimd = mkBatch { preset = "3d-essentials"; };
      languageWorld = mkBatch { preset = "3d-world"; simd = false; };
      languageWorldSimd = mkBatch { preset = "3d-world"; };
      language3dStackArithmetic = mkBatch { preset = "3d-essentials"; directArithmetic = "stacks"; };
      languageWorldStackArithmetic = mkBatch { preset = "3d-world"; simd = false; directArithmetic = "stacks"; };
      languageCRounding = mkBatch { cRounding = true; };
      languageSelected = mkBatch {
        cRounding = true;
        symbols = [ "cr_hypot" "cr_atan2" "cr_sincos" "cr_sinf" "cr_sqrtf16" "cr_sincos_bf16" "cr_exp2l" "cr_atan2q" ];
      };
      roundingGuardControl = mkModule { lang = true; simd = true; roundingGuards = true; };
      languageSimdGeneric = mkModule { lang = true; simd = true; packing = "generic"; };
      languageSimdScalar = mkModule { lang = true; simd = true; packing = "none"; };
      selectedPatrol = mkScalar {
        symbols = [ "cr_sin" "cr_cos" "cr_atan2" "cr_hypot" "cr_exp" "cr_tanh" "cr_expm1" "cr_cbrt" "cr_atan" "cr_asin" "cr_acos" ];
      };
      selectedPrecision = mkScalar {
        symbols = [ "cr_tanf16" "cr_cos_bf16" "cr_tan_bf16" "cr_sincos_bf16" "cr_expl" "cr_exp2l" "cr_log2l" "cr_atan2l" "cr_sincos" ];
      };
      cRounding = mkModule {
        cRounding = true;
        selection = pkgs.lib.sort builtins.lessThan (map (k: k.symbol) (builtins.filter (k: k.precision == "binary32") kernels));
      };
      cli = pkgs.writeShellApplication {
        name = "core-math-wasm";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${./cli}/core-math-wasm.mjs' '${languageSimd}' '${languageCRounding}' '${version}' "$@"
        '';
      };
      batch = pkgs.runCommand "core-math-batch-fixture" { nativeBuildInputs = [ pkgs.wabt ]; } ''
        mkdir -p "$out"
        wat2wasm '${./bench/batch.wat}' -o "$out/batch.wasm"
        wasm-validate "$out/batch.wasm"
      '';
      probe = pkgs.writeShellApplication {
        name = "core-math-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/probe.mjs' '${module}/lib/core-math.wasm' '${batch}/batch.wasm' "$@"
        '';
      };
      languageProbe = pkgs.writeShellApplication {
        name = "core-math-language-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/language.mjs' '${language}' '${languageSimd}' "$@"
        '';
      };
      typescriptProbe = pkgs.writeShellApplication {
        name = "core-math-typescript-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/typescript.mjs' '${language}' "$@"
        '';
      };
      covarianceProbe = pkgs.writeShellApplication {
        name = "core-math-covariance-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/covariance.mjs' '${language}' '${languageSimd}' "$@"
        '';
      };
      templatePoolProbe = pkgs.writeShellApplication {
        name = "core-math-template-pool-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/template-pool.mjs' '${languageSimd}' "$@"
        '';
      };
      rotationProbe = pkgs.writeShellApplication {
        name = "core-math-rotation-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/rotation.mjs' '${languageSimd}' "$@"
        '';
      };
      packingProbe = pkgs.writeShellApplication {
        name = "core-math-packing-probe";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/bench/packing.mjs' '${languageSimdScalar}' '${languageSimdGeneric}' '${languageSimd}' "$@"
        '';
      };
      typescriptCheck = pkgs.runCommand "core-math-typescript-check" {
        nativeBuildInputs = [ pkgs.typescript ];
      } ''
        tsc -p '${self}/tsconfig.json'
        touch "$out"
      '';
      benchmarkReport = pkgs.writeShellApplication {
        name = "core-math-benchmark-report";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${./bench/report.mjs}' "$@"
        '';
      };
      benchmarkRunner = pkgs.writeShellApplication {
        name = "core-math-benchmark";
        bashOptions = [ "nounset" "pipefail" ];
        runtimeInputs = [ pkgs.nodejs profiling.packages.${pkgs.stdenv.hostPlatform.system}.default ];
        text = ''
          if [ -z "''${PERFORMANCE_HISTORY_URL:-}" ]; then
            printf 'Set PERFORMANCE_HISTORY_URL to an existing external file:// history directory.\n' >&2
            exit 2
          fi
          exec performance-profile run --config profiling.json --mode bm "$@"
        '';
      };
      benchmark = pkgs.symlinkJoin {
        name = "core-math-benchmark";
        paths = [ benchmarkRunner probe languageProbe typescriptProbe covarianceProbe templatePoolProbe rotationProbe packingProbe benchmarkReport ];
      };
      oracle = pkgs.stdenv.mkDerivation {
        pname = "core-math-mpfr-oracle";
        version = "0.1.0";
        dontUnpack = true;
        buildInputs = [ pkgs.mpfr pkgs.gmp ];
        strictDeps = true;
        dontConfigure = true;
        buildPhase = ''
          $CC -std=c11 -O2 -Wall -Wextra ${./tests/oracle.c} ${./tests/short-vectors.c} -lmpfr -lgmp -lm -o oracle
          $CC -std=gnu11 -O2 -Wall -Wextra ${./tests/binary128-vectors.c} -lmpfr -lgmp -lquadmath -o binary128-vectors
          $CC -std=c11 -O2 -Wall -Wextra ${./tests/binary80-vectors.c} -lmpfr -lgmp -lm -o binary80-vectors
          $CC -std=gnu11 -O2 -fno-fast-math -ffp-contract=off -iquote ${./src/wasm/nearest-env} \
            '-DCORE_MATH_EXP_SOURCE="${core-math}/src/binary64/exp/exp.c"' ${./tests/product-error.c} -lm -o product-error
        '';
        installPhase = "mkdir -p $out/bin; cp oracle product-error binary128-vectors binary80-vectors $out/bin/";
      };
      atan2Vectors = pkgs.runCommand "core-math-atan2-mpfr-vectors" {} ''
        '${oracle}/bin/oracle' --atan2 '${core-math}/src/binary64/atan2/atan2.wc' > "$out"
      '';
      atan2piVectors = pkgs.runCommand "core-math-atan2pi-mpfr-vectors" {} ''
        '${oracle}/bin/oracle' --atan2pi '${core-math}/src/binary64/atan2pi/atan2pi.wc' > "$out"
      '';
      hypotVectors = pkgs.runCommand "core-math-hypot-mpfr-vectors" {} ''
        '${oracle}/bin/oracle' --hypot '${core-math}/src/binary64/hypot/hypot.wc' > "$out"
      '';
      powVectors = pkgs.runCommand "core-math-pow-mpfr-vectors" {} ''
        '${oracle}/bin/oracle' --pow '${core-math}/src/binary64/pow/pow.wc' > "$out"
      '';
      unary64 = builtins.filter (k: k.precision == "binary64" && (k.arity or 1) == 1) kernels;
      unary64Vectors = pkgs.runCommand "core-math-unary64-mpfr-vectors" {} ''
        mkdir -p "$out"
        for kernel in ${nixpkgs.lib.concatMapStringsSep " " (k: baseNameOf (dirOf k.source)) unary64}; do
          '${oracle}/bin/oracle' --unary64 "$kernel" "${core-math}/src/binary64/$kernel/$kernel.wc" > "$out/$kernel.txt"
        done
      '';
      rawBinary64 = pkgs.runCommand "core-math-raw-binary64.wasm" { nativeBuildInputs = [ pkgs.wabt ]; } ''
        wat2wasm '${./tests/raw-binary64.wat}' -o "$out"
        wasm-validate "$out"
      '';
      upstreamBinary64 = pkgs.writeShellApplication {
        name = "check-upstream-binary64";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/tests/upstream-binary64.mjs' '${module}' '${core-math}' '${oracle}/bin/oracle' '${rawBinary64}' "$@"
        '';
      };
      upstreamBinary32 = pkgs.writeShellApplication {
        name = "check-upstream-binary32";
        runtimeInputs = [ pkgs.nodejs pkgs.wabt ];
        text = ''
          exec node '${self}/tests/binary32-shaped.mjs' '${core-math}' '${oracle}/bin/oracle' \
            '${nativeReference}/bin/core-math-native-reference' full '${module}' "$@"
        '';
      };
      upstreamBinary128 = pkgs.writeShellApplication {
        name = "check-upstream-binary128";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/tests/binary128.mjs' full '${core-math}' '${oracle}/bin/binary128-vectors' \
            '${nativeReference}/bin/core-math-native-reference' '${module}'
        '';
      };
      upstreamBinary80 = pkgs.writeShellApplication {
        name = "check-upstream-binary80";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          exec node '${self}/tests/binary80.mjs' full '${core-math}' '${oracle}/bin/binary80-vectors' \
            '${nativeReference}/bin/core-math-native-reference' '${module}'
        '';
      };
      nativeKernelSource = k:
        # The two upstream compound translation units use the same helper name.
        if k.symbol == "cr_compound_bf16" then pkgs.writeText "compound-bfloat-reference.c" ''
          #define as_compoundf_special coremath_bfloat_compound_special
          #include "${core-math}/${k.source}"
        '' else "${core-math}/${k.source}";
      nativeReference = pkgs.stdenv.mkDerivation {
        pname = "core-math-native-reference";
        inherit version;
        dontUnpack = true;
        dontConfigure = true;
        strictDeps = true;
        buildPhase = ''
          cp '${pkgs.writeText "kernels.h" (nixpkgs.lib.concatMapStringsSep "\n" (k:
            if k.precision == "binary16" && (k.arity or 1) == 1 && (k.results or 1) == 1 then "KERNEL16(${k.symbol})"
            else if k.precision == "binary16" && (k.arity or 1) == 1 && (k.results or 1) == 2 then "KERNEL16_PAIR(${k.symbol})"
            else if k.precision == "binary16" && (k.arity or 1) == 2 && (k.results or 1) == 1 then "KERNEL16_BINARY(${k.symbol})"
            else if k.precision == "binaryb16" && (k.arity or 1) == 1 && (k.results or 1) == 1 then "KERNELBF16(${k.symbol})"
            else if k.precision == "binaryb16" && (k.arity or 1) == 1 && (k.results or 1) == 2 then "KERNELBF16_PAIR(${k.symbol})"
            else if k.precision == "binaryb16" && (k.arity or 1) == 2 && (k.results or 1) == 1 then "KERNELBF16_BINARY(${k.symbol})"
            else if k.precision == "binary32" && (k.results or 1) == 2 then "KERNEL32_PAIR(${k.symbol})"
            else if k.precision == "binary32" && (k.arity or 1) == 2 then "KERNEL32_BINARY(${k.symbol})"
            else if k.precision == "binary32" && (k.arity or 1) == 1 then "KERNEL32(${k.symbol})"
            else if k.precision == "binary64" && (k.arity or 1) == 1 && (k.results or 1) == 2 then "KERNEL64_PAIR(${k.symbol})"
            else if k.precision == "binary64" && (k.arity or 1) == 1 then "KERNEL64_UNARY(${k.symbol})"
            else if k.precision == "binary64" && (k.arity or 1) == 2 then "KERNEL64_BINARY(${k.symbol})"
            else if k.precision == "binary80" && (k.arity or 1) == 1 && (k.results or 1) == 1 then "KERNEL80_UNARY(${k.symbol})"
            else if k.precision == "binary80" && (k.arity or 1) == 2 && (k.results or 1) == 1 then "KERNEL80_BINARY(${k.symbol})"
            else if k.precision == "binary128" && (k.arity or 1) == 1 && (k.results or 1) == 1 then "KERNEL128_UNARY(${k.symbol})"
            else if k.precision == "binary128" && (k.arity or 1) == 2 && (k.results or 1) == 1 then "KERNEL128_BINARY(${k.symbol})"
            else throw "native reference signature missing for ${k.symbol}") kernels)}' kernels.h
          $CC -std=gnu11 -O2 -Wall -Wextra -fno-fast-math -frounding-math -ffp-contract=off -I. \
            '${./tests/native-rounding.c}' ${nixpkgs.lib.concatMapStringsSep " " (k: "'${nativeKernelSource k}'") kernels} \
            -lm -o core-math-native-reference
        '';
        installPhase = ''
          mkdir -p "$out/bin" "$out/share/licenses/core-math-native-reference"
          cp core-math-native-reference "$out/bin/"
          cp '${./LICENSE}' "$out/share/licenses/core-math-native-reference/core-math-wasm.txt"
          cp '${core-math}/LICENSE' "$out/share/licenses/core-math-native-reference/CORE-MATH.txt"
        '';
      };
      pages = import ./pages {
        inherit pkgs version languageSimd languageCRounding;
        product = language3dStackArithmetic;
        readme = ./README.md;
      };
      suite = pkgs.writeShellApplication {
        name = "test-suite";
        bashOptions = [ "nounset" "pipefail" ];
        runtimeInputs = [ pkgs.nodejs pkgs.wabt pkgs.wasmtime ];
        text = ''
          test -f '${typescriptCheck}' || exit 1
          test -f '${import ./pages/elm/checks.nix { inherit pkgs; }}' || exit 1
          node '${self}/tests/pages.mjs' '${pages}' || exit "$?"
          node '${self}/tests/cli.mjs' '${pages}' --browser || exit "$?"
          node '${self}/tests/run.mjs' '${module}' '${safe}' '${broken}' '${oracle}/bin/oracle' '${core-math}' '${batch}/batch.wasm' \
            '${language}' '${languageSafe}' '${languageSimd}' '${cli}/bin/core-math-wasm' \
            '${nativeReference}/bin/core-math-native-reference' '${atan2Vectors}' '${unary64Vectors}' '${roundingGuardControl}' '${hypotVectors}' '${rawBinary64}' '${powVectors}' \
            '${oracle}/bin/product-error' '${atan2piVectors}' '${oracle}/bin/binary128-vectors' '${oracle}/bin/binary80-vectors' \
            '${selectedPatrol}' '${selectedPrecision}' '${cRounding}' '${languageCRounding}' '${languageSelected}' \
            '${language3d}' '${language3dSimd}' '${languageWorld}' '${languageWorldSimd}' \
            '${language3dStackArithmetic}' '${languageWorldStackArithmetic}' || exit "$?"
        '';
      };
      checkCRounding = pkgs.writeShellApplication {
        name = "check-c-rounding";
        runtimeInputs = [ pkgs.nodejs ];
        text = ''
          node '${self}/tests/c-rounding.mjs' '${cRounding}' \
            '${nativeReference}/bin/core-math-native-reference' '${oracle}/bin/oracle' '${core-math}' full
          exec node '${self}/tests/c-rounding-kernels.mjs' '${cRounding}' \
            '${nativeReference}/bin/core-math-native-reference' '${oracle}/bin/oracle' '${core-math}' full
        '';
      };
    in { inherit pages module safe broken oracle suite benchmark batch language languageSafe languageSimd language3d language3dSimd languageWorld languageWorldSimd languageSimdGeneric languageSimdScalar languageCRounding cli nativeReference upstreamBinary64 upstreamBinary32 upstreamBinary128 upstreamBinary80 cRounding checkCRounding; };
  in {
    lib.mkScalar = { system, ... }@args: (wasm (import nixpkgs { inherit system; })).mkScalar (builtins.removeAttrs args [ "system" ]);
    lib.mkBatch = { system, ... }@args: (wasm (import nixpkgs { inherit system; })).mkBatch (builtins.removeAttrs args [ "system" ]);
    packages = each (pkgs: let p = make pkgs {}; in {
      default = p.module;
      safe = p.safe;
      test-suite = p.suite;
      pages = p.pages;
      benchmark = p.benchmark;
      batch-fixture = p.batch;
      batch = p.language;
      batch-3d = p.language3d;
      batch-3d-simd = p.language3dSimd;
      batch-3d-world = p.languageWorld;
      batch-3d-world-simd = p.languageWorldSimd;
      batch-deluxe = p.language;
      batch-deluxe-simd = p.languageSimd;
      batch-safe = p.languageSafe;
      batch-simd = p.languageSimd;
      batch-c-rounding = p.languageCRounding;
      batch-simd-generic = p.languageSimdGeneric;
      batch-simd-scalar-interpreter = p.languageSimdScalar;
      core-math-wasm = p.cli;
      native-reference = p.nativeReference;
      c-rounding = p.cRounding;
      check-c-rounding = p.checkCRounding;
      check-upstream-binary32 = p.upstreamBinary32;
      check-upstream-binary64 = p.upstreamBinary64;
      check-upstream-binary128 = p.upstreamBinary128;
      check-upstream-binary80 = p.upstreamBinary80;
      check-upstream-unary64 = p.upstreamBinary64;
    });
    # These experimental packages are evaluated only when explicitly selected.
    legacyPackages = each (pkgs: let p = make pkgs { contentAddressedScalar = true; }; in {
      scalar-ca = p.module;
      test-suite-ca = p.suite;
    });
    checks = each (pkgs: { complete = pkgs.runCommand "core-math-wasm-check" {} ''
      ${(make pkgs {}).suite}/bin/test-suite
      touch "$out"
    ''; });
    devShells = each (pkgs: { default = pkgs.mkShell {
      packages = [ pkgs.zig_0_17 pkgs.nodejs pkgs.mpfr pkgs.gmp pkgs.clang pkgs.wabt pkgs.wasmtime ];
    }; });
  };
}
