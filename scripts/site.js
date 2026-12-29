// scripts/site.js: the whole site into build/site: the landing page (site/) with its links written into it, and the game (npm run build)
// under play/.
import fs from "node:fs"
import path from "node:path"

process.chdir(path.dirname(import.meta.dirname))
const { repository, homepage } = JSON.parse(fs.readFileSync("package.json", "utf8"))
const values = { REPOSITORY: repository, HOME: homepage, DOWNLOAD: `${repository}/releases/latest/download` }

fs.rmSync("build/site", { recursive: true, force: true })
fs.cpSync("site", "build/site", { recursive: true })
fs.writeFileSync("build/site/index.html", fs.readFileSync("site/index.html", "utf8").replace(/\{\{([A-Z]+)\}\}/g, (all, name) => values[name]))
fs.copyFileSync("public/icons/icon_192.png", "build/site/icon.png")
fs.cpSync("build/page", "build/site/play", { recursive: true })
console.log("✓ build/site")
