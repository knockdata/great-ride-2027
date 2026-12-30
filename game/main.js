// game/main.js — the page's beginning: in a phone's browser the guide to its home screen; else the game where the browser can draw it, or a
// word that says so.
import { show_install_guide } from "game/drive/install_guide.jsx"
import { install_way, notice } from "game/drive/page.js"
import { request_device } from "lib/ui/device.js"
import { translate } from "lib/language.js"

// a phone takes the graphics away from a page that was long in the background: nothing is drawn from then on
function begin_again() {
	notice(translate("The drawing stopped. Tap to begin again."))
	addEventListener("click", () => location.reload())
}

async function start_game() {
	const device = await request_device()
	if (device !== undefined) {
		device.lost.then(begin_again)
		await import("game/drive/app.jsx")
	} else {
		notice(translate("This browser is too old for the game. Update it, or open the page in Chrome."))
	}
}

if (install_way.value !== "") {
	show_install_guide()
} else {
	await start_game()
}
