// scripts/facts.js: the apps' version, from package.json, and the files each system reads it from.
import fs from "node:fs"

export const { version: VERSION } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"))

export function macInfo() {
	const facts = {
		CFBundleExecutable: "GreatRide",
		CFBundleIdentifier: "com.knockdata.greatride",
		CFBundleName: "Great Ride 2027",
		CFBundleDisplayName: "Great Ride 2027",
		CFBundleIconFile: "icon",
		CFBundlePackageType: "APPL",
		CFBundleShortVersionString: VERSION,
		CFBundleVersion: VERSION,
		// the first whose web view has WebGPU
		LSMinimumSystemVersion: "26.0",
		LSApplicationCategoryType: "public.app-category.simulation-games",
	}
	const lines = Object.entries(facts).map(([name, value]) => `\t<key>${name}</key>\n\t<string>${value}</string>`)
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${lines.join("\n")}
	<key>NSHighResolutionCapable</key>
	<true/>
</dict>
</plist>
`
}

export function windowsResources() {
	const numbers = `${VERSION.split(".").join(",")},0`
	return `1 ICON "icon/icon.ico"
1 24 "native/windows.manifest"
1 VERSIONINFO
FILEVERSION ${numbers}
PRODUCTVERSION ${numbers}
BEGIN
	BLOCK "StringFileInfo"
	BEGIN
		BLOCK "040904b0"
		BEGIN
			VALUE "CompanyName", "KnockData"
			VALUE "FileDescription", "Great Ride 2027"
			VALUE "FileVersion", "${VERSION}"
			VALUE "ProductName", "Great Ride 2027"
			VALUE "ProductVersion", "${VERSION}"
		END
	END
	BLOCK "VarFileInfo"
	BEGIN
		VALUE "Translation", 0x409, 1200
	END
END
`
}

export function windowsManifest(architecture, publisher) {
	const values = {
		VERSION,
		ARCHITECTURE: architecture,
		PUBLISHER: publisher.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
	}
	const template = fs.readFileSync(new URL("../native/AppxManifest.xml", import.meta.url), "utf8")
	return template.replace(/\{\{([A-Z_]+)\}\}/g, (all, name) => values[name])
}
