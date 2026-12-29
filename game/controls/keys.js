// game/controls/keys.js — the keyboard as two hands (1223-6), for a computer, where no phone is held: the arrows are the pedals and
// the wheel, A and D turn the head, made into the same raw numbers a phone gives (hands.js), so the same filter reads them.
//
//   const keys = drive_keys(held)
//   keys.step(delta)      { roll, pitch, yaw, roll_rate, pitch_rate, yaw_rate, gas, brake, aided } after delta seconds more. aided: 0, the car
//                         never steers by itself (lane_help.js, way_ahead.js): it keeps the way it has when a key is let go
//   keys.pressed()        the keys that say one thing a press, once a frame: Q and E the signal, Enter the engine,
//                         D or R forwards or backwards with R, P parked written into held (panel.jsx), and whether M, the map, V, the
//                         next view, and Space, a pause, were pressed: { map, view, pause }
import { key_down, key_pressed } from "lib/ui/input.js"

// how far a key held turns the wheel, as a phone's tilt (degrees), and how soon: it begins and ends softly, there and back, so a short
// press turns it a little and a long one all the way in half a second
const TILT = 26
const SOFTLY = 7
// how long a foot takes to a pedal's end
const HAND_SECONDS = 0.3
// a sudden turn of the whole phone: so many degrees a second, so far (hands.js reads the speed)
const TURN_SPEED = 120
const TURN = 24

// value moved towards goal by at most step
function towards(value, goal, step) {
	return value < goal ? Math.min(goal, value + step) : Math.max(goal, value - step)
}

export function drive_keys(held) {
	const hand = { roll: 0, roll_rate: 0, yaw: 0, gas: 0, brake: 0 }
	const down = new Map()

	// two keys pulling two ways: -1, 0 or 1
	function between(less, more) {
		return (key_down(more) ? 1 : 0) - (key_down(less) ? 1 : 0)
	}

	function step(delta) {
		const share = delta / HAND_SECONDS
		const side = between("ArrowLeft", "ArrowRight")
		const roll_rate = hand.roll_rate + (SOFTLY * SOFTLY * (side * TILT - hand.roll) - 2 * SOFTLY * hand.roll_rate) * delta
		const roll = hand.roll + roll_rate * delta
		const yaw = towards(hand.yaw, between("KeyA", "KeyD") * TURN, TURN_SPEED * delta)
		const yaw_rate = (yaw - hand.yaw) / delta
		hand.roll = roll
		hand.roll_rate = roll_rate
		hand.yaw = yaw
		hand.gas = towards(hand.gas, key_down("ArrowUp") ? 1 : 0, share)
		hand.brake = towards(hand.brake, key_down("ArrowDown") ? 1 : 0, share)
		return { roll, pitch: 0, yaw, roll_rate, pitch_rate: 0, yaw_rate, gas: hand.gas, brake: hand.brake, aided: 0 }
	}

	// true in the first frame that sees the key down (a press and its release between two frames too)
	function newly(code) {
		const is_down = key_down(code) || key_pressed(code)
		const was_down = down.get(code) === true
		down.set(code, is_down)
		return is_down && was_down === false
	}

	function pressed() {
		if (newly("KeyQ")) {
			held.signal = held.signal === -1 ? 0 : -1
		} else {
			// the left signal as it was
		}
		if (newly("KeyE")) {
			held.signal = held.signal === 1 ? 0 : 1
		} else {
			// the right signal as it was
		}
		if (newly("Enter")) {
			held.start += 1
		} else {
			// the engine as it was
		}
		if (newly("KeyR")) {
			held.gear = held.gear === "D" ? "R" : "D"
		} else {
			// the gear as it was
		}
		if (newly("KeyP")) {
			held.gear = "P"
		} else {
			// not parked
		}
		return { map: newly("KeyM"), view: newly("KeyV"), pause: newly("Space") }
	}

	return { step, pressed }
}
