// game/car/lane_help.js — the car keeps to its lane as long as the phone is held about straight (1223-6): between a kerb and the
// middle of a street there is little more than half a metre beside the car, and who sits at its left does not see the right wheels.
// It is a light hand on the wheel: a little drift is taken back and a slight bend followed, a real bend is the player's to drive.
//
//   lane_bend(road, state, wheel, numbers)      how much the car's way is bent for that, 1 / metres, + to the right. state: drive.js;
//                                               wheel: the player's (-1 to 1); 0 where no lane goes the car's way
import { street_at } from "game/road/road.js"

// the lane is looked at so far ahead: seconds of driving, and at least so many metres
const AHEAD_SECONDS = 1.8
const AHEAD_LEAST = 10
// up to this much wheel the help is whole, from this much on the player steers alone
const HOLDS_STILL = 0.04
const STEERS = 0.2
// the lane's middle no further to the side than this, metres: further out the car leaves the lane, and is let go little by little
const IN_LANE = 1.3
const LEAVES = 1.9
// a lane that runs another way than the car by more than this (degrees) is not the one it is in
const SAME_WAY = 18
// the way is bent no more than so much, 1 / metres, nor so that it pulls more than so much, metres a second squared
const BEND_MOST = 1 / 110
const PULL_MOST = 0.7

// 1 up to `whole`, 0 from `none` on
function fading(value, whole, none) {
	return Math.max(0, Math.min(1, (none - value) / (none - whole)))
}

export function lane_bend(road, state, wheel, numbers) {
	const speed = state.car.speed
	const held = numbers.lane_help * fading(Math.abs(wheel), HOLDS_STILL, STEERS)
	let bend = 0
	if (road !== undefined && held > 0 && speed > 0.5 && state.car.gear === "D") {
		const way = state.heading * Math.PI / 180
		const ahead = Math.max(AHEAD_LEAST, speed * AHEAD_SECONDS)
		const [x, y, z] = state.place
		const here = street_at(road, x, z, state.heading, y)
		const there = street_at(road, x + Math.sin(way) * ahead, z - Math.cos(way) * ahead, state.heading, y)
		if (here !== undefined && there !== undefined && here.name === there.name && here.away < LEAVES && goes_with(here, state) && goes_with(there, state)) {
			const aside = (there.lane.x - x) * Math.cos(way) + (there.lane.z - z) * Math.sin(way)
			const forward = (there.lane.x - x) * Math.sin(way) - (there.lane.z - z) * Math.cos(way)
			const most = Math.min(BEND_MOST, PULL_MOST / (speed * speed))
			const wanted = 2 * aside / (aside * aside + forward * forward)
			bend = Math.max(-most, Math.min(most, wanted)) * held * fading(here.away, IN_LANE, LEAVES)
		} else {
			// a crossing, or no lane that goes the car's way
		}
	} else {
		// the player steers
	}
	return bend
}

function goes_with(found, state) {
	return Math.abs(((found.lane.heading - state.heading) % 360 + 540) % 360 - 180) < SAME_WAY
}
