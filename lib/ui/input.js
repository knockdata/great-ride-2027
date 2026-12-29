// lib/ui/input.js — the keyboard. key_down(code): held now; key_pressed(code): pressed since the last frame, which canvas.js runs and
// then forgets the presses. The codes are the browser's own (KeyboardEvent.code). A letter, an arrow, Space and Enter are the page's: an
// app's window would beep at each one nobody takes.
import { after_frame } from "lib/ui/canvas.js"

const OURS = /^(Key.|Arrow.+|Space|Enter)$/
const keys_down = new Set()
const keys_pressed = new Set()

function key_event(event) {
	const on_button = /^(Space|Enter)$/.test(event.code) && event.target instanceof HTMLButtonElement
	if (OURS.test(event.code) && !on_button && !event.metaKey && !event.ctrlKey && !event.altKey) {
		event.preventDefault()
	} else {
		// the browser's own, or the button's that has the focus
	}
	if (event.type === "keydown") {
		if (keys_down.has(event.code) === false) {
			keys_pressed.add(event.code)
		} else {
			// held: the keyboard repeats it
		}
		keys_down.add(event.code)
	} else {
		keys_down.delete(event.code)
	}
}

addEventListener("keydown", key_event, true)
addEventListener("keyup", key_event, true)
// the page lost focus: nothing is held any more
addEventListener("blur", () => keys_down.clear())
// a frame is over: the presses it was told of are forgotten
after_frame(() => keys_pressed.clear())

export function key_down(code) {
	return keys_down.has(code)
}

export function key_pressed(code) {
	return keys_pressed.has(code)
}
