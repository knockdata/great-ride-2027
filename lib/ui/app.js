// lib/ui/app.js — the page.
//
//   mount(make)      what make() gives is the page from now on
//   safe_area()      what a phone's camera and home line cover of the page, in points: { top, right, bottom, left }
import { scope } from "lib/ui/signal.js"

let probe

export function mount(make) {
	const [root] = scope(make)
	document.body.append(root.dom)
}

export function safe_area() {
	if (probe === undefined) {
		probe = document.createElement("div")
		probe.className = "safe_probe"
		document.body.append(probe)
	} else {
		// made before
	}
	const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(probe)
	return { top: parseFloat(paddingTop), right: parseFloat(paddingRight), bottom: parseFloat(paddingBottom), left: parseFloat(paddingLeft) }
}
