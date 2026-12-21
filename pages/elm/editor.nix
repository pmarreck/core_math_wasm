# Shared MIT line editor and canvas renderer for Ghostty Web 0.4.0.
{ pkgs }:
let
  base = "https://raw.githubusercontent.com/pmarreck/xattr_stream/9bc6368c499c60d5c1f307ad6afacb800ba555a2/web/shared/ghostty/v1";
  source = pkgs.fetchurl {
    url = "${base}/LineEditor.elm";
    hash = "sha256-+H6eCpHD1NW6vtiRHkPFMDZdXzPGyyDT5eCYjaQPxmc=";
  };
in {
  install = "cp ${source} src/LineEditor.elm\n";
  renderer = pkgs.fetchurl {
    url = "${base}/ghostty.mjs";
    hash = "sha256-4sC0jIh7OLUTU6kNE2cW43DKs7nJf4/pnHjfZ3X5mZI=";
  };
  license = pkgs.fetchurl {
    url = "${base}/LICENSE";
    hash = "sha256-Iz258IS7MCPDDBtGWsLOo6GMHKr2vEVcyrMWx/IxYnY=";
  };
}
