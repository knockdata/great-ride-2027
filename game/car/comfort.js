// game/car/comfort.js — how much of the car's own shaking the driver's view shows (1226-5). On a phone in the hand it is a small thing;
// on a large screen the whole world tilts before eyes whose body feels nothing, and that makes one dizzy. So the larger the picture,
// the calmer it is: the horizon stays level, bumps are smoothed out, and only a real hill lifts or lowers the view. The car itself
// drives as before (drive.js), so a drive that was written down goes the same way.
//
//   inches_of(box, kind)                              the picture's diagonal, from its points; kind: "phone", "tablet", "computer"
//   movement_on(inches)                               how much is shown: 1 (all of it, a phone) down to LEAST; undefined: a TV
//   calm_step(calm, pitch, roll, height, delta, movement)
//                                                     the car as the view has it delta seconds later: { pitch, roll, height, … }
//                                                     (degrees, metres); calm undefined: a drive that begins
//
// numbers.json's "movement" takes more away, on every screen: 1 leaves it as said here, 0 is as calm as it gets.
import { mixed } from "game/road/space.js"

// points an inch; a computer's screens lie between 90 and 127
const POINTS_AN_INCH = { phone: 153, tablet: 132, computer: 105 }
// up to this many inches all of it is shown, from the second number on the least
const SMALL = 7
const LARGE = 27
const LEAST = 0.15
// a TV is large, but stands further away
const TV = 0.3
// a hill is followed within so many seconds, and the road's height
const HILL_SECONDS = 0.9
const HEIGHT_SECONDS = 0.35
// the view is never further from the car's own height than this, metres; a car that jumps this far was put somewhere else
const APART = 0.15
const JUMP = 1.5

export function inches_of(box, kind) {
	return Math.hypot(box.width, box.height) / POINTS_AN_INCH[kind]
}

export function movement_on(inches) {
	const share = Math.max(0, Math.min(1, ((inches ?? SMALL) - SMALL) / (LARGE - SMALL)))
	return inches === undefined ? TV : 1 - share * (1 - LEAST)
}

export function calm_step(calm, pitch, roll, height, delta, movement) {
	let next = { hill: pitch, level: height, climb: 0 }
	if (calm !== undefined && delta <= 1 && Math.abs(height - calm.level) < JUMP) {
		// the height is followed with the pace it changes at, so on a long hill the view does not lag behind
		const kept = Math.exp(-delta / HEIGHT_SECONDS)
		const expected = calm.level + calm.climb * delta
		const missed = height - expected
		next = {
			hill: mixed(calm.hill, pitch, 1 - Math.exp(-delta / HILL_SECONDS)),
			level: expected + missed * (1 - kept * kept),
			climb: delta > 0 ? calm.climb + missed * (1 - kept) * (1 - kept) / delta : calm.climb,
		}
	} else {
		// it begins here
	}
	const level = Math.max(height - APART, Math.min(height + APART, next.level))
	return { ...next, pitch: mixed(next.hill, pitch, movement), roll: roll * movement, height: mixed(level, height, movement) }
}
