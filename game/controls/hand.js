// game/controls/hand.js — how a phone is held in two hands, lying: its tilt and its turns, from the page's motion events.
//
//   taken()              called in a tap, as a drive begins: asks an iPhone for its motion, makes an Android's page the whole screen, lying
//   held()               { there, roll, pitch, yaw, roll_rate, pitch_rate, yaw_rate }, degrees and degrees a second. roll: to the right;
//                        pitch: its upper edge towards the player; yaw: about the upright, all it was turned since the start. there: false
//                        on a computer, or while the phone says nothing
//   refused              a ref: the phone may not say how it is held
//   awake(wanted)        the screen stays on, or may sleep
//   knock(strength)      a knock in the hands, 0 to 1, where the phone can
//
// Two things differ between browsers. The iPhone's gives gravity one way round, others the other way. And the turning rates stand for
// x, y, z in its events and for z, x, y in the others', as the standard says: which of the two it is shows by itself, as gravity
// moves in the turning phone by gravity x rate.
import { ref } from "lib/ui/ui.js"

const GRAVITY = 9.81
const RADIANS = Math.PI / 180
const APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
const TOUCHED = navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches
// how much of the older samples' misfit is kept
const KEPT = 0.98
// a gap longer than this (seconds) is the page in the background: what was turned meanwhile is not known
const GAP = 0.25
// the phone stands on its end once this little of gravity is left across it (within about 6 degrees of upright)
const ON_END = 0.01
// a knock on a phone that can only be switched on and off, milliseconds at full strength
const KNOCK = 30
// rate about x, y, z: Apple's order, and the standard's
const ORDERS = [
	({ alpha, beta, gamma }) => [alpha, beta, gamma],
	({ alpha, beta, gamma }) => [beta, gamma, alpha],
]

export const refused = ref(false)

const misfit = APPLE ? [0, 1e-6] : [1e-6, 0]
let listening = false
// the last sample, { time, gravity, rate }
let last
let yaw = 0
let angles = { roll: 0, pitch: 0, roll_rate: 0, pitch_rate: 0, yaw_rate: 0 }
let lock
let wants_light = false

function cross(one, other) {
	return [one[1] * other[2] - one[2] * other[1], one[2] * other[0] - one[0] * other[2], one[0] * other[1] - one[1] * other[0]]
}

// which way the player's right hand is in the phone's own axes, by how the page is turned
function right_hand() {
	const angle = ((screen.orientation?.angle ?? window.orientation ?? 0) + 360) % 360
	return { 0: [1, 0], 90: [0, -1], 180: [-1, 0], 270: [0, 1] }[angle] ?? [0, -1]
}

// the angles of a phone whose player's right is this way; before: the ones to keep where gravity says nothing
function angles_of({ gravity, rate }, [right_x, right_y], before) {
	const length = Math.hypot(...gravity)
	let result = { ...before, roll_rate: 0, pitch_rate: 0, yaw_rate: 0 }
	if (length > 0.1) {
		// what the player calls right and up, in the phone's axes; out of the screen is z either way
		const right = (right_x * gravity[0] + right_y * gravity[1]) / length
		const up = (right_x * gravity[1] - right_y * gravity[0]) / length
		const out = gravity[2] / length
		const turn_right = right_x * rate[0] + right_y * rate[1]
		const turn_up = right_x * rate[1] - right_y * rate[0]
		const turn_out = rate[2]
		// gravity stands still in the world, so in the turning phone it moves by gravity x rate
		const right_moves = up * turn_out - out * turn_up
		const up_moves = out * turn_right - right * turn_out
		const out_moves = right * turn_up - up * turn_right
		const across = up * up + out * out
		result.roll = Math.asin(Math.max(-1, Math.min(1, right))) / RADIANS
		// about gravity itself, which points down: a turn right-handed about it is one to the right, seen from above
		result.yaw_rate = (right * turn_right + up * turn_up + out * turn_out) / RADIANS
		if (across > ON_END) {
			result.roll_rate = right_moves / Math.sqrt(across) / RADIANS
			result.pitch = Math.atan2(-out, -up) / RADIANS
			result.pitch_rate = (out_moves * up - out * up_moves) / across / RADIANS
		} else {
			// on its end: its pitch stays
		}
	} else {
		// falling: the angles stay
	}
	return result
}

// how far each order's rates are from how gravity really moved since the last sample
function compare(gravity, rates, passed) {
	rates.forEach((rate, index) => {
		const moves = cross(gravity, rate)
		const off = gravity.reduce((sum, value, axis) => sum + (value - last.gravity[axis] - moves[axis] * passed) ** 2, 0)
		misfit[index] = misfit[index] * KEPT + off
	})
}

function moved({ acceleration, accelerationIncludingGravity: whole, rotationRate }) {
	if (typeof whole?.x === "number" && typeof acceleration?.x === "number" && typeof rotationRate?.alpha === "number") {
		const sign = APPLE ? 1 : -1
		const gravity = ["x", "y", "z"].map((axis) => sign * (whole[axis] - acceleration[axis]) / GRAVITY)
		const time = performance.now() / 1000
		const rates = ORDERS.map((order) => order(rotationRate).map((value) => value * RADIANS))
		const passed = last === undefined ? 0 : time - last.time
		if (passed > 0) {
			compare(gravity, rates, passed)
		} else {
			// the first one
		}
		const rate = rates[misfit[0] <= misfit[1] ? 0 : 1]
		last = { time, gravity, rate }
		// the turn about gravity is the same whichever way the phone lies
		yaw += passed > 0 && passed < GAP ? angles_of(last, [0, -1], angles).yaw_rate * passed : 0
	} else {
		// a computer's browser sends one empty event
	}
}

function listen() {
	if (listening === false) {
		listening = true
		addEventListener("devicemotion", moved)
	} else {
		// heard already
	}
}

async function ask_motion() {
	try {
		const answer = await DeviceMotionEvent.requestPermission()
		refused.value = answer !== "granted"
		if (answer === "granted") {
			listen()
		} else {
			// the panel says so
		}
	} catch (error) {
		console.log(`hand: no motion: ${error.message}`)
	}
}

async function lie_down() {
	try {
		await document.documentElement.requestFullscreen({ navigationUI: "hide" })
		await screen.orientation.lock("landscape")
	} catch (error) {
		console.log(`hand: the page stays as it is: ${error.message}`)
	}
}

export function taken() {
	if (TOUCHED) {
		if (typeof globalThis.DeviceMotionEvent?.requestPermission === "function") {
			ask_motion()
		} else {
			listen()
		}
		if (typeof document.documentElement.requestFullscreen === "function" && document.fullscreenElement === null) {
			lie_down()
		} else {
			// an iPhone's page is full screen only from the home screen
		}
	} else {
		// a computer
	}
}

export function held() {
	angles = last === undefined ? angles : angles_of(last, right_hand(), angles)
	return { there: last !== undefined, ...angles, yaw }
}

async function keep_light() {
	try {
		if (wants_light && document.visibilityState === "visible") {
			lock = await navigator.wakeLock?.request("screen")
		} else {
			await lock?.release()
			lock = undefined
		}
	} catch (error) {
		console.log(`hand: the screen may sleep: ${error.message}`)
	}
}

export function awake(wanted) {
	wants_light = wanted
	keep_light()
}

// a lock is gone once the page was hidden
document.addEventListener("visibilitychange", keep_light)

export function knock(strength) {
	if (TOUCHED) {
		navigator.vibrate?.(Math.round(strength * KNOCK))
	} else {
		// nothing to knock
	}
}
