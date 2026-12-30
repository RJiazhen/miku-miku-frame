import vue from "@vitejs/plugin-vue";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";

const { version } = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
) as { version: string };

// The legacy upstream distribution publishes browser globals. Convert its four
// module headers at build time so the renderer needs only ES module imports.
export default defineConfig({
  publicDir: false,
  define: { __APP_VERSION__: JSON.stringify(version) },
  build: { license: { fileName: "THIRD-PARTY.md" } },
  optimizeDeps: { exclude: ["js-aruco2"] },
  plugins: [
    vue(),
    {
      name: "aruco-esm",
      enforce: "pre",
      /** Map the library's global namespace declarations to named exports. */
      transform(source, id) {
        if (!/\/js-aruco2\/src\/(aruco|cv|svd|posit1)\.js$/.test(id.split("?")[0])) return;
        return source
          .replace(/^this\.(AR|CV|SVD|POS) = \1;/gm, "export { $1 };")
          .replace(
            /^var (CV|SVD) = this\.\1 .*$/gm,
            (_, name) => "import { " + name + ' } from "./' + name.toLowerCase() + '.js";',
          );
      },
    },
  ],
});
