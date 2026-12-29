// game/drive/page.js — the page round the game: what it runs on, its service worker, and how it is added to a phone's home screen.
//
//   on_phone                whether it is a phone or a tablet, held in two hands
//   install_way             a ref: "" (a computer, or it runs from the home screen already), "prompt" (the browser offers its own Install),
//                           "ios_safari", "ios_browser" (another browser of an iPhone), "android_chrome" or "android_samsung"
//   install()               asks the browser for its own Install
//   keep_files()            the service worker (public/worker.js) keeps what was fetched on the device
//   notice(words)           words over all of the page, for a browser that cannot draw the game
import "game/drive/page.css"
import { ref } from "lib/ui/ui.js"
import { translate } from "lib/language.js"

export const on_phone = navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches
// the browser's own Install, kept until its button is pressed
let offered
export const install_way = ref(way_now())

document.body.dataset.turn = translate("Turn Your Phone Sideways")

function from_home_screen() {
	return matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches || navigator.standalone === true
}

function way_now() {
	const agent = navigator.userAgent
	let way = ""
	if (on_phone === false || from_home_screen()) {
		// nothing to add
	} else if (offered !== undefined) {
		way = "prompt"
	} else if (/Android/.test(agent)) {
		way = /SamsungBrowser/.test(agent) ? "android_samsung" : "android_chrome"
	} else if (/iPhone|iPad|iPod|Macintosh/.test(agent)) {
		way = /CriOS|FxiOS|EdgiOS|OPiOS/.test(agent) ? "ios_browser" : "ios_safari"
	} else {
		// a computer with a touch screen
	}
	return way
}

addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault()
	offered = event
	install_way.value = way_now()
})

export function install() {
	offered?.prompt()
	offered = undefined
	install_way.value = way_now()
}

export async function keep_files() {
	try {
		if (import.meta.env.PROD && navigator.serviceWorker !== undefined && location.protocol.startsWith("http")) {
			await navigator.serviceWorker.register("worker.js")
			await navigator.storage?.persist?.()
		} else {
			// being worked on, or an app that has its files beside it
		}
	} catch (error) {
		console.log(`page: the files are not kept: ${error.message}`)
	}
}

export function notice(words) {
	document.body.dataset.notice = words
}
