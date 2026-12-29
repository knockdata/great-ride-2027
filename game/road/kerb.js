// game/road/kerb.js — a street's edge is forgiving (1223-6): who drifts against it at a small angle is led along it, as a tyre rubs
// along the kerbstone, without a knock and without losing speed; only who drives at it steeply gets over it. The edge is where the
// road ends, whatever lies beyond: a pavement, grass, a wall. On the player's own drives of 24 December most of the 53 knocks at a
// kerb came at less than ten degrees, with the wheel held straight.
//
//   feet_of(numbers)                            how far beside the car's middle its wheels are for a kerb, metres: further in than they
//                                               are, so that every street is that much wider than it looks
//   led_along(road, state, delta, numbers)      how the car is led in this step: { turn (degrees, + to the right), x, z (metres) }, or
//                                               undefined where no edge is near or it is met steeply. state: drive.js
//   lane_beside(road, state)                    the lane beside the car, { x, z, heading, y }, or undefined
//   on_the_road(road, lane, long, y)            false where that lane, so many metres ahead of the car's middle, leads over grass or a
//                                               pavement (slabs across a bridge): there is no edge there
import { kind_at, street_at, ROAD } from "game/road/road.js"

const AXLE = 1.35
const TRACK = 0.8
// the edge is felt this far round a wheel, metres
const ROUND = 0.55
// so much of what is round a wheel lies beyond the edge when it begins to be led, and when it is led with full strength
const BEGINS = 0.15
const WHOLE = 0.5
// up to this angle to the edge the car is led, from the second on it drives over it, degrees
const LED_UP_TO = 34
const CLIMBS_FROM = 44
// how fast the car is turned along the edge: this share of the angle a second, degrees a second at most, and whole from so fast on
const TURNS = 9
const TURNS_MOST = 100
const TURNS_FROM = 2.5
// over the edge it comes back so fast, metres a second
const COMES_OFF = 0.35

const PLACES = places()

// the places round a wheel that are looked at, metres from it: its own, and two rings
function places() {
	const found = [[0, 0]]
	for (const [ring, count] of [[ROUND / 2, 6], [ROUND, 12]]) {
		for (let number = 0; number < count; number += 1) {
			const angle = number / count * Math.PI * 2
			found.push([Math.cos(angle) * ring, Math.sin(angle) * ring])
		}
	}
	return found
}

export function feet_of(numbers) {
	return Math.max(0.1, TRACK - numbers.edge_gives)
}

// what lies beyond the edge round a place: { share (0 to 1), away_x, away_z (which way the road is; both 0 where all is alike) }
function beyond(road, x, z, y) {
	let count = 0
	let sum_x = 0
	let sum_z = 0
	for (const [side_x, side_z] of PLACES) {
		if (kind_at(road, x + side_x, z + side_z, y) !== ROAD) {
			count += 1
			sum_x -= side_x
			sum_z -= side_z
		} else {
			// the road
		}
	}
	const long = Math.hypot(sum_x, sum_z)
	return { share: count / PLACES.length, away_x: long > 0.05 ? sum_x / long : 0, away_z: long > 0.05 ? sum_z / long : 0 }
}

export function lane_beside(road, state) {
	const [x, y, z] = state.place
	return street_at(road, x, z, state.heading, y)?.lane
}

export function on_the_road(road, lane, long, y) {
	const way = lane === undefined ? 0 : lane.heading * Math.PI / 180
	return lane === undefined || kind_at(road, lane.x + Math.sin(way) * long, lane.z - Math.cos(way) * long, y) === ROAD
}

// 0 up to low, 1 from high on
function rising(value, low, high) {
	return Math.max(0, Math.min(1, (value - low) / (high - low)))
}

export function led_along(road, state, delta, numbers) {
	const { speed } = state.car
	const [x, y, z] = state.place
	const way = state.heading * Math.PI / 180
	const ahead = speed < 0 ? -1 : 1
	const go_x = Math.sin(way) * ahead
	const go_z = -Math.cos(way) * ahead
	const feet = feet_of(numbers)
	let away_x = 0
	let away_z = 0
	let most = 0
	let led = undefined
	let lane = undefined
	let asked = false
	for (const long of [AXLE, -AXLE]) {
		for (const side of [-feet, feet]) {
			const found = beyond(road, x + Math.sin(way) * long + Math.cos(way) * side, z - Math.cos(way) * long + Math.sin(way) * side, y)
			const strong = rising(found.share, BEGINS, WHOLE)
			lane = strong > 0 && !asked ? lane_beside(road, state) : lane
			asked = asked || strong > 0
			if (strong > 0 && (found.away_x !== 0 || found.away_z !== 0) && on_the_road(road, lane, long, y)) {
				away_x += found.away_x * strong
				away_z += found.away_z * strong
				most = Math.max(most, found.share)
			} else {
				// no edge there, or the wheel is far beyond it
			}
		}
	}
	const together = Math.hypot(away_x, away_z)
	const held = numbers.kerb_help * Math.min(1, together)
	if (held > 0.01 && Math.abs(speed) > 0.05) {
		const face_x = away_x / together
		const face_z = away_z / together
		// how steeply the car goes at the edge, degrees; less than 0: it goes away from it
		const into = -(go_x * face_x + go_z * face_z)
		const steep = Math.asin(Math.max(-1, Math.min(1, into))) * 180 / Math.PI
		const lets = held * (1 - rising(steep, LED_UP_TO, CLIMBS_FROM))
		if (lets > 0) {
			// to the right when the road lies there
			const side = go_x * face_z - go_z * face_x > 0 ? 1 : -1
			const turned = steep > 0 ? Math.min(steep * TURNS, TURNS_MOST) * lets * Math.min(1, Math.abs(speed) / TURNS_FROM) * delta : 0
			// past the edge it goes no further in, and comes off little by little
			const past = rising(most, WHOLE - 0.1, WHOLE + 0.2)
			const back = (Math.max(0, into) * Math.abs(speed) * past + COMES_OFF * rising(most, WHOLE, WHOLE + 0.3) * Math.min(1, Math.abs(speed))) * lets * delta
			led = { turn: side * Math.min(turned, Math.max(0, steep)), x: face_x * back, z: face_z * back }
		} else {
			// steeply: over it
		}
	} else {
		// no edge near, or the car stands
	}
	return led
}
