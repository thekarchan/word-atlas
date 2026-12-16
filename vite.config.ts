import { defineConfig, type Plugin } from "vite";
import { createHash } from "node:crypto";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { IncomingMessage, ServerResponse } from "node:http";

const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** Keep public catalog metadata in the shell and load list transcriptions on demand. */
function atlasStartup(): Plugin {
  const sourcePath = path.join(ROOT, "web/public/atlas/index.json");
  const key = "\0virtual:atlas-startup";
  const parse = () => {
    const { id, count, cefr, ...details } = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
    const ipa: string[] = details.words.map((row: unknown[]) => row[3]);
    const words = details.words.map(([wordId, word, zh, , level, topic, media]: unknown[]) => [
      wordId, word, zh, "", level, topic, media,
    ]);
    return { meta: { id, count, cefr }, index: JSON.stringify({ id, count, cefr, ...details, words }), ipa: JSON.stringify(ipa) };
  };
  let build = false;
  let snapshot: ReturnType<typeof parse> | undefined;
  const assetPath = (name: string, bytes: string) => {
    const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 20);
    return `assets/atlas-${name}-${hash}.json`;
  };
  return {
    name: "atlas-startup",
    configResolved(config) {
      build = config.command === "build";
    },
    buildStart() {
      if (build) snapshot = parse();
    },
    resolveId(id) {
      return id === "virtual:atlas-startup" ? key : null;
    },
    load(id) {
      if (id !== key) return null;
      this.addWatchFile(sourcePath);
      const data = snapshot ?? parse();
      const indexPath = build ? assetPath("index", data.index) : "atlas/index.json";
      const ipaPath = build ? assetPath("ipa", data.ipa) : null;
      return `export const atlasMeta = ${JSON.stringify(data.meta)};
export const atlasIndexPath = ${JSON.stringify(indexPath)};
export const atlasIpaPath = ${JSON.stringify(ipaPath)};`;
    },
    transformIndexHtml(html) {
      const indexPath = snapshot ? assetPath("index", snapshot.index) : "atlas/index.json";
      return html.replace("__ATLAS_START_INDEX__", indexPath);
    },
    generateBundle() {
      if (!snapshot) this.error("Missing the atlas build snapshot.");
      // Keep the stable copy in public/atlas for the dictionary generator and older builds.
      this.emitFile({ type: "asset", fileName: assetPath("index", snapshot.index), source: snapshot.index });
      this.emitFile({ type: "asset", fileName: assetPath("ipa", snapshot.ipa), source: snapshot.ipa });
    },
  };
}

/** Paint the HTML launcher without waiting for the full app stylesheet. */
function fastShellStyles(): Plugin {
  return {
    name: "fast-shell-styles",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html) {
        return html.replace(/<link rel="stylesheet"([^>]*?)>/g, (link, attrs) =>
          `<link rel="stylesheet" media="print" data-shell-style onload="this.media='all'" onerror="this.dataset.failed='true'"${attrs}><noscript>${link}</noscript>`,
        );
      },
    },
  };
}

// Local-only content is never copied into dist or the public archive.
function localMedia(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const route = (req.url || "").split("?")[0];
  const root = path.join(ROOT, ".local");
  if (route === "/local/catalog.json") {
    const file = path.join(root, "catalog.json");
    if (!fs.existsSync(file)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    fs.createReadStream(file).pipe(res);
    return;
  }
  const match = route.match(/^\/local\/media\/(image|uk|us|sentence)\/(\d{1,5})$/);
  if (!match) {
    next();
    return;
  }
  try {
    const map = JSON.parse(fs.readFileSync(path.join(root, "media-map.json"), "utf8"));
    const stored = map[match[2]]?.[match[1]];
    const file =
      typeof stored === "string"
        ? path.isAbsolute(stored)
          ? stored
          : path.resolve(root, stored)
        : undefined;
    if (!file || !fs.existsSync(file)) {
      res.statusCode = 404;
      res.end();
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const types: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".wav": "audio/wav",
      ".mp3": "audio/mpeg",
      ".m4a": "audio/mp4",
    };
    res.setHeader("Content-Type", types[ext] || "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=3600");
    res.setHeader("Accept-Ranges", "bytes");
    const size = fs.statSync(file).size;
    const range = req.headers.range;
    if (range) {
      const r = range.match(/^bytes=(\d+)-(\d*)$/);
      const start = r ? Number(r[1]) : -1;
      const end = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
      if (start < 0 || start > end || start >= size) {
        res.statusCode = 416;
        res.setHeader("Content-Range", `bytes */${size}`);
        res.end();
        return;
      }
      res.statusCode = 206;
      res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
      res.setHeader("Content-Length", end - start + 1);
      fs.createReadStream(file, { start, end }).pipe(res);
    } else {
      res.setHeader("Content-Length", size);
      fs.createReadStream(file).pipe(res);
    }
  } catch {
    res.statusCode = 404;
    res.end();
  }
}

/**
 * Serve `assets/` at /assets/ in dev, so `VITE_ASSET_BASE=/assets` works fully
 * offline. In production the same tree is published to Cloudflare R2.
 */
function localAssets(req: IncomingMessage, res: ServerResponse, next: () => void) {
  const route = decodeURIComponent((req.url || "").split("?")[0]);
  if (!route.startsWith("/assets/")) {
    next();
    return;
  }
  const file = path.join(ROOT, route);
  if (!file.startsWith(path.join(ROOT, "assets")) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    next();
    return;
  }
  const types: Record<string, string> = {
    ".webp": "image/webp",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".mp3": "audio/mpeg",
    ".json": "application/json; charset=utf-8",
  };
  res.setHeader("Content-Type", types[path.extname(file).toLowerCase()] || "application/octet-stream");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Accept-Ranges", "bytes");
  const size = fs.statSync(file).size;
  const range = req.headers.range;
  if (range) {
    const r = range.match(/^bytes=(\d+)-(\d*)$/);
    const start = r ? Number(r[1]) : -1;
    const end = r && r[2] ? Math.min(Number(r[2]), size - 1) : size - 1;
    if (start < 0 || start > end || start >= size) {
      res.statusCode = 416;
      res.setHeader("Content-Range", `bytes */${size}`);
      res.end();
      return;
    }
    res.statusCode = 206;
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Content-Length", end - start + 1);
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.setHeader("Content-Length", size);
  fs.createReadStream(file).pipe(res);
}

export default defineConfig({
  // The React app lives in web/; media lives in assets/ and is served from R2.
  root: path.join(ROOT, "web"),
  // Read .env / .env.local from the repo root, not from web/.
  envDir: ROOT,
  // Deploy under a sub-path with ATLAS_BASE=/words/ npm run build
  base: process.env.ATLAS_BASE || "/",
  publicDir: path.join(ROOT, "web", "public"),
  plugins: [
    react(),
    atlasStartup(),
    fastShellStyles(),
    {
      name: "private-local-library",
      configureServer(server) {
        server.middlewares.use(localAssets);
        server.middlewares.use(localMedia);
      },
      configurePreviewServer(server) {
        server.middlewares.use(localAssets);
        server.middlewares.use(localMedia);
      },
    },
  ],
  server: { port: 5188, strictPort: true },
  preview: { port: 5188, strictPort: true },
  build: {
    outDir: path.join(ROOT, "dist"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 600,
  },
});
