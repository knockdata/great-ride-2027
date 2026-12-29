// game/main.js — the page's beginning: the game where the browser can draw it, else a word that says so.
import { notice } from "game/drive/page.js"
import { request_device } from "lib/ui/device.js"
import { translate } from "lib/language.js"

// a phone takes the graphics away from a page that was long in the background: nothing is drawn from then on
function begin_again() {
	notice(translate("The drawing stopped. Tap to begin again."))
	addEventListener("click", () => location.reload())
}

const device = await request_device()
if (device !== undefined) {
	device.lost.then(begin_again)
	await import("game/drive/app.jsx")
} else {
	notice(translate("This browser is too old for the game. Update it, or open the page in Chrome."))
}
