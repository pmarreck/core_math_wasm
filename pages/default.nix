{ pkgs, product, readme, version, languageSimd, languageCRounding }:
let
  editor = import ./elm/editor.nix { inherit pkgs; };
  # This release bundles the terminal and libghostty Wasm in a single script.
  ghostty = pkgs.fetchurl {
    url = "https://registry.npmjs.org/ghostty-web/-/ghostty-web-0.4.0.tgz";
    hash = "sha256-kL9HO2x/Q6teUu6Y2CleBPscawe5KOl5VInfHoy4gC4=";
  };
in pkgs.runCommand "core-math-pages" {
  nativeBuildInputs = [ pkgs.nodejs pkgs.pandoc ];
} ''
  mkdir "$out"
  tar xzf ${ghostty} package/dist/ghostty-web.umd.cjs package/LICENSE
  cp package/dist/ghostty-web.umd.cjs "$out/ghostty.js"
  cp ${product}/lib/core-math.wasm "$out/"
  cp ${languageSimd}/lib/core-math.wasm "$out/full.wasm"
  cp ${languageCRounding}/lib/core-math.wasm "$out/directed.wasm"
  cp ${languageSimd}/share/core-math/{scalar.mjs,kernels.json} "$out/"
  cmp ${languageSimd}/share/core-math/kernels.json ${languageCRounding}/share/core-math/kernels.json
  cp ${../cli/command.mjs} "$out/core-math-wasm.mjs"
  cp ${product}/share/core-math/batch{,-abi,-direct,-results}.mjs "$out/"
  cp -r ${product}/share/core-math/licenses "$out/"
  tar -C ${languageSimd}/share/core-math --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner -cf - licenses | gzip -n > "$out/full.tar.gz"
  cp package/LICENSE "$out/ghostty-LICENSE.txt"
  cp ${./libghostty-LICENSE.txt} "$out/libghostty-LICENSE.txt"
  cp ${editor.license} "$out/LineEditor-LICENSE.txt"
  cp ${editor.renderer} "$out/ghostty.mjs"
  cp ${./icon.png} "$out/icon.png"
  cp ${./preview.png} "$out/preview.png"
  cp ${import ./elm { inherit pkgs; }}/elm.min.js "$out/"
  cp ${./.}/{app,terminal,benchmark,worker,runner,command-worker}.mjs "$out/"
  node ${./generate.mjs} ${readme} ${./page.html} "$out" '${version}' ${languageSimd}/share/core-math/provenance.json
  cp "$out/README.html" "$out/index.html"
  touch "$out/.nojekyll"
''
