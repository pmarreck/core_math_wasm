{ pkgs, product, readme }:
let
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
  cp ${product}/share/core-math/batch{,-abi,-direct,-results}.mjs "$out/"
  cp -r ${product}/share/core-math/licenses "$out/"
  cp package/LICENSE "$out/ghostty-LICENSE.txt"
  cp ${./libghostty-LICENSE.txt} "$out/libghostty-LICENSE.txt"
  cp ${./icon.png} "$out/icon.png"
  cp ${./preview.png} "$out/preview.png"
  cp ${./.}/{app,terminal,benchmark,worker}.mjs "$out/"
  node ${./generate.mjs} ${readme} ${./page.html} "$out"
  cp "$out/README.html" "$out/index.html"
  touch "$out/.nojekyll"
''
