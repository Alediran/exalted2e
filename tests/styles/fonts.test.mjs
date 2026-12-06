import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const STYLES_DIR = path.join(ROOT, "styles");
const FONTS_CSS = path.join(STYLES_DIR, "_fonts.css");

const stripComments = css => css.replace(/\/\*[\s\S]*?\*\//g, "");

function fontFaces(css) {
  return [...stripComments(css).matchAll(/@font-face\s*\{([^}]*)\}/g)].map(m => {
    const body = m[1];
    const get = re => body.match(re)?.[1]?.trim();
    return {
      family: get(/font-family:\s*["']?([^"';]+)["']?\s*;/),
      style:  get(/font-style:\s*([^;]+);/),
      weight: get(/font-weight:\s*([^;]+);/),
      urls:   [...body.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map(u => u[1]),
    };
  });
}

describe("bundled fonts", () => {
  const css = fs.readFileSync(FONTS_CSS, "utf8");
  const faces = fontFaces(css);

  it("system.json loads _fonts.css first", () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "system.json"), "utf8"));
    expect(manifest.styles[0]).toBe("styles/_fonts.css");
  });

  it("every @font-face src points at an existing local woff2 file", () => {
    expect(faces.length).toBeGreaterThan(0);
    for (const face of faces) {
      expect(face.urls.length, `${face.family} ${face.weight}`).toBeGreaterThan(0);
      for (const url of face.urls) {
        expect(url, "font url must be local").not.toMatch(/^(https?:)?\/\//);
        const file = path.resolve(STYLES_DIR, url);
        expect(fs.existsSync(file), `missing ${url}`).toBe(true);
        expect(fs.readFileSync(file).subarray(0, 4).toString("latin1"), url).toBe("wOF2");
      }
    }
  });

  it("covers every family/weight/style the system tokens rely on", () => {
    const have = new Set(faces.map(f => `${f.family}|${f.weight}|${f.style}`));
    const required = [
      "Cinzel|400|normal", "Cinzel|600|normal", "Cinzel|700|normal",
      "Crimson Text|400|normal", "Crimson Text|400|italic",
      "Crimson Text|600|normal", "Crimson Text|700|normal", "Crimson Text|700|italic",
    ];
    for (const key of required) expect(have.has(key), key).toBe(true);
  });

  it("ships the OFL license for each bundled family", () => {
    for (const f of ["OFL-Cinzel.txt", "OFL-CrimsonText.txt"]) {
      expect(fs.existsSync(path.join(ROOT, "fonts", f)), f).toBe(true);
    }
  });

  it("no stylesheet loads fonts from a remote host or uses a misplaced @import", () => {
    for (const name of fs.readdirSync(STYLES_DIR).filter(f => f.endsWith(".css"))) {
      const src = stripComments(fs.readFileSync(path.join(STYLES_DIR, name), "utf8"));
      expect(src, name).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
      // @import is only valid before every other rule; anything later is silently ignored.
      const firstImport = src.search(/@import\b/);
      if (firstImport !== -1) {
        expect(src.slice(0, firstImport).trim(), `${name}: @import after other rules`).not.toMatch(/[{}]/);
      }
    }
  });
});
