// game/controls/steering_wheel_window.js — the steering wheel on USB that the Mac's or the Windows app's window reads for the page
// (native/steering_wheel/steering_wheel.h). In a browser there is none.
//
//   available           whether the page stands in such a window
//   held()              what the wheel said last: { product, turned, gas, brake, clutch, hat, pressed }, undefined without one
//   spring(strength)    how hard it is drawn back to its middle, 0 to 1
//   push(force)         it is pushed to a side until told otherwise, -1 to 1
// The window answers after a moment, so each held() asks for the next one, and hands over the spring and the push.
const mac = globalThis.webkit?.messageHandlers?.steering_wheel
const windows = globalThis.great_ride_steering_wheel

export const available = mac !== undefined || windows !== undefined

const forces = { spring: 0, push: 0 }
let now
let asking = false

async function ask() {
	asking = true
	try {
		const answer = mac !== undefined ? JSON.parse(await mac.postMessage([forces.spring, forces.push])) : await windows(forces.spring, forces.push)
		now = answer ?? undefined
	} catch (error) {
		console.log(`steering wheel: ${error.message}`)
		now = undefined
	}
	asking = false
}

export function held() {
	if (available && asking === false) {
		ask()
	} else {
		// no window that reads one, or it has not answered yet
	}
	return now
}

export function spring(strength) {
	forces.spring = strength
}

export function push(force) {
	forces.push = force
}
