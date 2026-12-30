// scripts/apps.js: the apps, a window with a web view and the page (npm run build) beside it, into build/:
//
//   npm run apps               the app for each system this computer can build for
//   npm run apps -- mac        build/Great Ride 2027.app, for both kinds of Mac
//   npm run apps -- windows    build/windows-x64/ and -arm64/, compiled by zig, on any system
import { execSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import { macInfo, windowsResources } from "./facts.js"

const WINDOWS = { x64: "x86_64-windows-gnu", arm64: "aarch64-windows-gnu" }
const WHEEL = "native/steering_wheel/"
const WINDOWS_LIBRARIES = ["dxguid", "ole32", "oleaut32", "shell32", "shlwapi", "user32", "version", "advapi32", "dwmapi", "uuid"]

process.chdir(path.dirname(import.meta.dirname))

function run(command) {
	console.log(`  ${command}`)
	execSync(command, { stdio: "inherit" })
}

// the install guide's recordings are for a phone's browser alone
function copyPage(folder) {
	fs.cpSync("build/page", folder, { recursive: true, filter: (file) => file !== path.join("build/page", "install") })
}

// what reads a steering wheel (native/steering_wheel), compiled for a system: its object files
function compileWheel(compiler, system) {
	const parts = ["steering_wheel", "steering_wheel_report", `steering_wheel_${system}`]
	for (const part of parts) {
		run(`${compiler} -c ${WHEEL}${part}.c -o build/${part}.o`)
	}
	return parts.map((part) => `build/${part}.o`).join(" ")
}

function buildMac() {
	const app = "build/Great Ride 2027.app"
	fs.rmSync(app, { recursive: true, force: true })
	fs.mkdirSync(`${app}/Contents/MacOS`, { recursive: true })
	fs.mkdirSync(`${app}/Contents/Resources`, { recursive: true })
	fs.writeFileSync(`${app}/Contents/Info.plist`, macInfo())
	fs.copyFileSync("icon/icon.icns", `${app}/Contents/Resources/icon.icns`)
	copyPage(`${app}/Contents/Resources/page`)
	const program = `"${app}/Contents/MacOS/GreatRide"`
	const target = "-Os -arch arm64 -arch x86_64 -mmacosx-version-min=26.0"
	const wheel = compileWheel(`/usr/bin/clang ${target}`, "mac")
	run(`/usr/bin/clang++ -std=c++17 -fobjc-arc ${target} native/mac.mm ${wheel} -framework Cocoa -framework IOKit -framework WebKit -framework UniformTypeIdentifiers -Wl,-dead_strip -o ${program}`)
	run(`strip -x ${program}`)
	run(`codesign --force --sign - "${app}"`)
	console.log(`✓ ${app}`)
}

function buildWindows() {
	fs.writeFileSync("build/windows.rc", windowsResources())
	for (const [name, target] of Object.entries(WINDOWS)) {
		const folder = `build/windows-${name}`
		fs.rmSync(folder, { recursive: true, force: true })
		copyPage(`${folder}/page`)
		const libraries = WINDOWS_LIBRARIES.map((library) => `-l${library}`).join(" ")
		const wheel = compileWheel(`zig cc -target ${target} -Os`, "windows")
		run(`zig c++ -target ${target} -std=c++17 -Os -s -w -I. -Inative -Inative/webview native/windows.cc ${wheel} build/windows.rc -o ${folder}/GreatRide.exe -Wl,--subsystem,windows ${libraries}`)
		console.log(`✓ ${folder}`)
	}
}

function hasZig() {
	try {
		execSync("zig version", { stdio: "ignore" })
		return true
	} catch (error) {
		console.warn(`no Windows app: zig is not there (${error.message})`)
		return false
	}
}

const PARTS = { mac: buildMac, windows: buildWindows }
const wanted = process.argv.slice(2)
const here = [process.platform === "darwin" ? "mac" : "", hasZig() ? "windows" : ""].filter((name) => name !== "")
for (const name of wanted.length > 0 ? wanted : here) {
	PARTS[name]()
}
