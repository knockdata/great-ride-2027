// vite.config.js — the page: index.html, its code in code/, and public/ beside it as it is (the assets, the service worker). files.json,
// written after a build, names every file with its hash, which the service worker keeps them by.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, writeFileSync } from "node:fs"
import { join, relative, resolve } from "node:path"
import { defineConfig } from "vite"

const out = resolve(import.meta.dirname, "build/page")
const alias = { game: resolve(import.meta.dirname, "game"), lib: resolve(import.meta.dirname, "lib") }
// JSX is lib/ui/components.js's own create_element
const oxc = { jsx: { runtime: "classic", pragma: "create_element", pragmaFrag: "undefined" } }

function own_jsx() {
	return {
		name: "own-jsx",
		enforce: "pre",
		transform(code, id) {
			return id.endsWith(".jsx") ? { code: `import { create_element } from "lib/ui/ui.js"; ${code}`, map: null } : undefined
		},
	}
}

function files_by_hash() {
	return {
		name: "files-by-hash",
		apply: "build",
		closeBundle() {
			const files = readdirSync(out, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => relative(out, join(entry.parentPath, entry.name)).replaceAll("\\", "/"))
			const kept = files.filter((file) => /^(assets|code)\//.test(file)).sort()
			writeFileSync(join(out, "files.json"), JSON.stringify(Object.fromEntries(kept.map((file) => [file, createHash("sha256").update(readFileSync(join(out, file))).digest("hex").slice(0, 12)]))))
		},
	}
}

export default defineConfig({
	base: "./",
	resolve: { alias },
	oxc,
	plugins: [own_jsx(), files_by_hash()],
	worker: { format: "es" },
	build: { outDir: out, emptyOutDir: true, assetsDir: "code", target: "esnext", modulePreload: false, chunkSizeWarningLimit: 2000 },
})
