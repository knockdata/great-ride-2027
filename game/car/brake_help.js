// game/car/brake_help.js — the car brakes by itself before it runs into another (1223-6), as every new car does: late, so that the
// driver mostly brakes himself, and hard enough to stand behind it. It looks along the way the front wheels point.
//
//   helped_feet(state, driver, boxes, numbers)      driver as it was, or with the gas let go and the brake as hard as it takes.
//                                                   state: drive.js; boxes: the vehicles near by (traffic.js boxes_of)
//   pedal_for(slows, numbers)                       how far the brake is pressed (0 to 1) to slow by so many metres a second squared
import { WHEELBASE, GRAVITY } from "game/car/car.js"
import { STOREY } from "game/road/road.js"

const HALF_LONG = 2.25
// as wide as the car's way is looked at, metres to each side of its middle, and how far apart it is looked at
const HALF_WIDE = 0.78
const STEP = 0.4
// it stands so far behind the other, metres; nearer when the driver presses the gas
const STANDS_BEHIND = 1.3
const STANDS_NEAR = 0.7
const PRESSED = 0.08
// it helps once stopping takes this much, metres a second squared, does a little more than it takes, and stays on until it takes hardly
// anything
const HELPS_FROM = 3.2
const HELPS_ON = 0.4
const MORE = 1.1
// the gearbox pushes on by itself, metres a second squared
const CREEP = 0.5
// slower than this it is held once it is this near its place, metres a second and metres
const CREEPS = 2.4
const HOLDS = 0.25
// who presses the gas and steers so far, slower than this, goes round what stands there and is let: share of the wheel, metres a second
const ROUND = 0.3
const ROUND_UP_TO = 3.5
// another that goes about the car's way (the cosine between them), or stands: who comes towards it or crosses it is left to pass
const SAME_WAY = 0.5
const STANDS = 0.6

function is_in(box, x, z) {
	return Math.abs((x - box.x) * box.way_x + (z - box.z) * box.way_z) < box.half_long && Math.abs((z - box.z) * box.way_x - (x - box.x) * box.way_z) < box.half_wide
}

// metres the car can go on along its way before its front meets a box, at most reach
function free_way(state, box, reach, numbers) {
	const bend = Math.tan(state.car.wheel / numbers.steering_ratio * Math.PI / 180) / WHEELBASE
	let way = state.heading * Math.PI / 180
	let x = state.place[0]
	let z = state.place[2]
	let free = reach
	for (let far = 0; far < reach && free === reach; far += STEP) {
		for (const side of [-HALF_WIDE, 0, HALF_WIDE]) {
			free = is_in(box, x + Math.sin(way) * HALF_LONG + Math.cos(way) * side, z - Math.cos(way) * HALF_LONG + Math.sin(way) * side) ? far : free
		}
		way += bend * STEP
		x += Math.sin(way) * STEP
		z -= Math.cos(way) * STEP
	}
	return free
}

// how hard the car has to brake for one box, metres a second squared; 0: not at all
function asked_by(state, box, reach, stands, from, numbers) {
	const { speed } = state.car
	const way = state.heading * Math.PI / 180
	const along = box.way_x * Math.sin(way) - box.way_z * Math.cos(way)
	const near = Math.hypot(box.x - state.place[0], box.z - state.place[2]) < reach + HALF_LONG + box.half_long + 2 && !(Math.abs(box.y - state.place[1]) > STOREY)
	let asks = 0
	if (near && (along > SAME_WAY || box.speed < STANDS)) {
		const free = free_way(state, box, reach, numbers)
		const other = Math.max(0, along * box.speed)
		const room = free - stands
		const takes = speed > other ? (speed * speed - other * other) / (2 * Math.max(0.05, room)) * MORE : 0
		if (free < reach && room < HOLDS && speed < CREEPS && other < STANDS) {
			// it does not creep on
			asks = Math.max(takes, HELPS_FROM)
		} else if (free < reach && takes > from) {
			asks = takes + CREEP
		} else {
			// far enough off, or that one drives away
		}
	} else {
		// far off, or it passes by
	}
	return asks
}

export function pedal_for(slows, numbers) {
	return Math.pow(Math.min(1, Math.max(0, slows) / (numbers.brake_full * GRAVITY)), 1 / numbers.brake_curve)
}

export function helped_feet(state, driver, boxes, numbers) {
	const { speed, gear } = state.car
	const presses = driver.gas > PRESSED
	const goes_round = presses && Math.abs(driver.wheel) > ROUND && speed < ROUND_UP_TO
	let asks = 0
	if (numbers.brake_help > 0 && gear === "D" && speed >= 0 && !goes_round) {
		const from = state.car.brake > driver.brake + 0.05 ? HELPS_ON : HELPS_FROM
		const reach = 4 + speed * speed / (2 * HELPS_FROM) * 1.3
		for (const box of boxes) {
			asks = Math.max(asks, asked_by(state, box, reach, presses ? STANDS_NEAR : STANDS_BEHIND, from, numbers))
		}
	} else {
		// it goes backwards, or round what stands there
	}
	return asks > 0 ? { ...driver, gas: 0, brake: Math.max(driver.brake, pedal_for(asks, numbers)) } : driver
}
