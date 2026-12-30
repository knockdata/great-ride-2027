// scripts/site.js: the whole site into build/site: the game (npm run build), and over its page the landing page (site/) with its links
// written into it, which starts the game when it is opened from the home screen or with ?play.
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

process.chdir(path.dirname(import.meta.dirname))
const { repository, homepage } = JSON.parse(fs.readFileSync("package.json", "utf8"))
const game_page = fs.readFileSync("build/page/index.html", "utf8")
const version = (file) => createHash("sha256").update(fs.readFileSync(`site/${file}`)).digest("hex").slice(0, 8)
const values = {
	SCRIPT: `site.js?${version("site.js")}`,
	STYLE: `site.css?${version("site.css")}`,
	REPOSITORY: repository,
	HOME: homepage,
	DOWNLOAD: `${repository}/releases/latest/download`,
	GAME: game_page.match(/<script type="module"[^>]* src="([^"]+)"/)[1],
	GAME_STYLES: [...game_page.matchAll(/<link rel="stylesheet"[^>]* href="([^"]+)"/g)].map((link) => link[1]).join(" "),
	GAME_HEAD: game_page.match(/^<.*(manifest|apple-|mobile-web-app).*$/gm).join("\n\t\t"),
}

fs.rmSync("build/site", { recursive: true, force: true })
fs.cpSync("build/page", "build/site", { recursive: true })
fs.cpSync("site", "build/site", { recursive: true })
fs.writeFileSync("build/site/index.html", fs.readFileSync("site/index.html", "utf8").replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => values[name]))
fs.copyFileSync("public/icons/icon_192.png", "build/site/icon.png")
console.log("✓ build/site")
