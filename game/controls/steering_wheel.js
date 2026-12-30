// game/controls/steering_wheel.js — a real steering wheel with pedals, a Logitech G29 or G27 (steering_wheel_window.js): the car's
// own wheel turns as far as the player's, its pedals are the player's pedals, and the wheel's buttons are the car's stalks and switches.
//
//   const wheel = steering_wheel(held)
//   wheel.read(delta)          once a picture: { turned (degrees, + to the right), gas, brake, look, look_up }, undefined without a wheel;
//                              what its buttons switch is written into held (panel.jsx)
//   wheel.pressed()            { map, view }: whether the button of each was pressed since it was last asked
//   wheel.feels(car)           the car felt in the wheel: the faster it goes the more it wants to stand straight; it goes light when the
//                              tyres slide
//   wheel.knocked(strength)    a kerb or a bump: the wheel jerks to one side and back
//   wheel.rests()              nobody drives: the wheel turns freely
//   steered(driver, felt, speed, numbers)    the driver (hands.js) with the real wheel's turn in place of the phone's
//   wheel.product()            29 or 27, ON_PS4 for a G29 whose switch stands wrong, undefined without one: asked while the map is shown
//   wheel_words(product)       what a player with that wheel has to know, "" without one
import { held as wheel_held, spring, push } from "game/controls/steering_wheel_window.js"
import { front_most } from "game/car/car.js"
import { translate } from "lib/language.js"

// the wheel's buttons by their number: 0 to 17 are the same on both
const CROSS = 0
const CIRCLE = 2
const TRIANGLE = 3
const RIGHT_PADDLE = 4
const LEFT_PADDLE = 5
const SHARE = 8
const OPTIONS = 9
// the gear stick's six gears forwards stand from here on, then its reverse gear
const FIRST_GEAR = 12
const GEARS = 6
const REVERSE = { 29: 18, 27: 22 }
// a G29 whose switch stands on PS4
export const ON_PS4 = 4

// how hard the wheel wants to stand straight: at rest, and more for each metre a second, at most; and while the tyres slide
const REST_SPRING = 0.12
const SPRING_BY_SPEED = 0.022
const MOST_SPRING = 0.7
const SLIDING_SPRING = 0.06
// a knock goes to one side so long, then to the other (seconds)
const KNOCK_SECONDS = 0.05

export function wheel_words(product) {
	const words = {
		29: translate("G29: paddles signal, Options starts, ✕ is D or R, ○ is P, △ view, Share map"),
		27: translate("G27: paddles signal, the gear stick is D and R"),
		4: translate("Set the switch on the G29 to PS3"),
	}
	return words[product] ?? ""
}

export function steering_wheel(held) {
	let before = 0
	let asked = { map: false, view: false }
	// the pushes still to come: { force, seconds }
	let pushes = []

	// what one press of a button does
	function switched(number) {
		if (number === RIGHT_PADDLE) {
			held.signal = held.signal === 1 ? 0 : 1
		} else if (number === LEFT_PADDLE) {
			held.signal = held.signal === -1 ? 0 : -1
		} else if (number === OPTIONS) {
			held.start += 1
		} else if (number === CROSS) {
			held.gear = held.gear === "D" ? "R" : "D"
		} else if (number === CIRCLE) {
			held.gear = "P"
		} else if (number === TRIANGLE) {
			asked.view = true
		} else if (number === SHARE) {
			asked.map = true
		} else {
			// a button that does nothing
		}
	}

	// the gear stick put into a gear: any forwards is D. Between two gears the car keeps the one it had
	function geared(number, product) {
		if (number === REVERSE[product]) {
			held.gear = "R"
		} else if (number >= FIRST_GEAR && number < FIRST_GEAR + GEARS) {
			held.gear = "D"
		} else {
			// no gear
		}
	}

	function read(delta) {
		const now = wheel_held()
		let felt = undefined
		if (now !== undefined && now.product !== ON_PS4) {
			for (let number = 0; number < 32; number += 1) {
				if ((now.pressed >>> number & 1) === 1 && (before >>> number & 1) === 0) {
					switched(number)
					geared(number, now.product)
				} else {
					// up, or down before
				}
			}
			before = now.pressed
			knock_on(delta)
			// the arrows turn and raise the eyes
			const { hat } = now
			const look = hat >= 1 && hat <= 3 ? 1 : hat >= 5 && hat <= 7 ? -1 : 0
			const look_up = hat === 0 || hat === 1 || hat === 7 ? 1 : hat >= 3 && hat <= 5 ? -1 : 0
			felt = { turned: now.turned, gas: now.gas, brake: now.brake, look, look_up }
		} else {
			before = 0
		}
		return felt
	}

	function pressed() {
		const result = asked
		asked = { map: false, view: false }
		return result
	}

	function feels(car) {
		const speed = Math.abs(car.speed)
		spring(car.sliding === true ? SLIDING_SPRING : Math.min(MOST_SPRING, REST_SPRING + SPRING_BY_SPEED * speed))
	}

	function knocked(strength) {
		pushes = [{ force: strength, seconds: KNOCK_SECONDS }, { force: -strength, seconds: KNOCK_SECONDS }]
	}

	// the push that is due now
	function knock_on(delta) {
		if (pushes.length > 0) {
			push(pushes[0].force)
			pushes[0].seconds -= delta
			pushes = pushes.filter((one) => one.seconds > 0)
		} else {
			push(0)
		}
	}

	function product() {
		return wheel_held()?.product
	}

	function rests() {
		pushes = []
		push(0)
		spring(0)
	}

	return { read, pressed, feels, knocked, rests, product }
}

// the car's wheel stands where the player's does, as far as the tyres can follow at this speed
export function steered(driver, felt, speed, numbers) {
	const most = front_most(Math.max(0.1, Math.abs(speed)), numbers) * 180 / Math.PI * numbers.steering_ratio
	const wheel = Math.max(-1, Math.min(1, felt.turned / most))
	return { ...driver, wheel, look: felt.look === 0 ? driver.look : felt.look, look_up: felt.look_up }
}
