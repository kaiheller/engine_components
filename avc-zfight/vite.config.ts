// A small IFC viewer for comparing what this fork of engine_components draws with
// what the AV-Connector PoC draws (z-fighting). It runs on the fork's own source
// (packages/core/src), not on a published @thatopen/components, so a change in the
// fork shows here right away.
//
// The IFC files come from the PoC's checkout: AVC_FIXTURES names its fixtures
// folder, by default ../av-connector-poc/fixtures beside this repository.
/* eslint-disable import/no-extraneous-dependencies */
import * as fs from "fs";
import * as path from "path";
import { defineConfig, type Connect } from "vite";

const here = path.dirname(new URL(import.meta.url).pathname);
const repo = path.resolve(here, "..");
const fixtures = path.resolve(
  process.env.AVC_FIXTURES ??
    path.join(repo, "..", "av-connector-poc", "fixtures"),
);

// Every .ifc under the fixtures folder, as paths relative to it.
const listIfc = (dir: string, prefix = ""): string[] => {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory())
      return listIfc(path.join(dir, entry.name), relative);
    return entry.name.toLowerCase().endsWith(".ifc") ? [relative] : [];
  });
};

// Serves a file from `root`, refusing paths that climb out of it.
const sendFrom = (
  root: string,
  relative: string,
  res: Parameters<Connect.NextHandleFunction>[1],
  type: string,
) => {
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) {
    res.statusCode = 404;
    res.end();
    return;
  }
  res.setHeader("Content-Type", type);
  fs.createReadStream(file).pipe(res);
};

const localAssets = () => ({
  name: "avc-local-assets",
  configureServer(server: { middlewares: Connect.Server }) {
    server.middlewares.use((req, res, next) => {
      const url = decodeURIComponent((req.url ?? "").split("?")[0]);
      if (url === "/fixtures.json") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ folder: fixtures, files: listIfc(fixtures) }));
      } else if (url.startsWith("/fixtures/")) {
        sendFrom(
          fixtures,
          url.slice("/fixtures/".length),
          res,
          "application/octet-stream",
        );
      } else if (url.startsWith("/wasm/")) {
        // web-ifc's wasm, from the installed package: same version as the PoC (0.0.77).
        const webIfc = path.join(repo, "node_modules", "web-ifc");
        sendFrom(webIfc, url.slice("/wasm/".length), res, "application/wasm");
      } else if (url === "/fragments-worker.mjs") {
        // The Fragments worker, from the installed package, as the PoC serves it.
        const dist = path.join(
          repo,
          "node_modules",
          "@thatopen",
          "fragments",
          "dist",
          "Worker",
        );
        sendFrom(dist, "worker.mjs", res, "text/javascript");
      } else {
        next();
      }
    });
  },
});

export default defineConfig({
  root: here,
  plugins: [localAssets()],
  resolve: {
    alias: {
      "@thatopen/components": path.join(
        repo,
        "packages",
        "core",
        "src",
        "index.ts",
      ),
    },
    dedupe: ["three"],
  },
  server: { port: 5180, fs: { allow: [repo] } },
});
