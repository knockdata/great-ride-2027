// lib/process.js — a moment for the page to draw, and memory given back.
//
//   await pause()              after the browser has done what waits: a timer would wait up to a second in a page behind another window
//   await wait(milliseconds)
//   let_go_of_bytes(bytes)     the memory of a Uint8Array given back now, not when the collection next runs; it is empty from then on

export function pause() {
	return new Promise((resolve) => {
		const { port1, port2 } = new MessageChannel()
		port1.onmessage = () => {
			port1.close()
			resolve()
		}
		port2.postMessage(0)
	})
}

export function wait(milliseconds) {
	return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

export function let_go_of_bytes(bytes) {
	if (bytes !== undefined && bytes.buffer.byteLength > 0) {
		bytes.buffer.transfer(0)
	} else {
		// given back already
	}
}
