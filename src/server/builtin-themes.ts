import abacusTheme from "../../themes/abacus.json";
import icebergTheme from "../../themes/iceberg.json";
import neovimTheme from "../../themes/neovim.json";
import nightOwlTheme from "../../themes/night-owl.json";
import vscodeTheme from "../../themes/vscode.json";

/** Built-in themes, bundled into the binary. Add a themes/<name>.json and register it here. */
export const BUILTIN_THEMES: Record<string, unknown> = {
  abacus: abacusTheme,
  iceberg: icebergTheme,
  neovim: neovimTheme,
  "night-owl": nightOwlTheme,
  vscode: vscodeTheme,
};
