# Shared MIT line editor and canvas renderer for Ghostty Web 0.4.0.
{ pkgs }:
let
  base = "https://raw.githubusercontent.com/pmarreck/xattr_stream/2a8de03c5ae2be483050ce973470c8e43b057d2c/web/shared/ghostty/v1";
  source = pkgs.fetchurl {
    url = "${base}/LineEditor.elm";
    hash = "sha256-+H6eCpHD1NW6vtiRHkPFMDZdXzPGyyDT5eCYjaQPxmc=";
  };
in {
  install = "cp ${source} src/LineEditor.elm\n";
  renderer = pkgs.fetchurl {
    url = "${base}/ghostty.mjs";
    hash = "sha256-3CG7IXtkSqONn3oQ4/4rXpOmhl3Pca7pR+JGvHASpv8=";
  };
  license = pkgs.fetchurl {
    url = "${base}/LICENSE";
    hash = "sha256-Iz258IS7MCPDDBtGWsLOo6GMHKr2vEVcyrMWx/IxYnY=";
  };
}
