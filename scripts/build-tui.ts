// Builds dist/pr-dashboard.tui.js.
//
// `bun build` on the CLI does not apply Solid's JSX transform, so the bundle
// ends up with plain `jsxDEV(...)` calls and eagerly evaluated props (no
// reactivity). Loading the .tsx from source works because opencode registers
// @opentui/solid's transform plugin. Use the same plugin here so the published
// bundle behaves identically to local source.
import solidTransformPlugin from "@opentui/solid/bun-plugin"

export async function buildTui(outdir = "dist") {
  const result = await Bun.build({
    entrypoints: ["plugins/pr-dashboard.tui.tsx"],
    outdir,
    target: "bun",
    plugins: [solidTransformPlugin],
    external: [
      "@opencode/plugin/tui",
      "@opentui/core",
      "@opentui/solid",
      "@opencode/theme/tui",
      "solid-js",
    ],
  })
  if (!result.success) {
    for (const log of result.logs) console.error(log)
    throw new Error("TUI bundle build failed")
  }
  return result
}

if (import.meta.main) {
  await buildTui().catch(() => process.exit(1))
}
