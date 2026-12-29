// game/traffic/stuck.js — a car that is stuck is put back on its street (1223-6): the driver presses the gas and nothing moves, because
// a wall, a post, water or the ground's edge is there. The picture goes dark for a moment, and the car stands free on the lane
// nearest to it, looking along it. Who is held by another car is stuck only after longer. So is one that holds a tram: it touches the
// player's car and can neither push it nor go round.
//
//   stuck_start()                                      nobody is stuck
//   stuck_step(stuck, car, driver, delta, road, boxes, find)      the same a step later. car: the state of drive.js; boxes: the vehicles near
//                                                      it (traffic.js boxes_of); find(): the place to stand on again (place_back),
//                                                      asked for once. Its place: set in the one step in which the car stands
//                                                      there; its dark: 0 to 1, how dark the picture is
//   place_back(road, traffic, car)                      { x, y, z, heading } on the best lane near the car, or undefined (y: where the
//                                                      lanes have heights, a city whose streets lie over each other)
//   put_back(car, place)                               the car standing there, its engine and gear as they were
import { stands_free } from "game/car/drive.js"
import { LANE } from "game/road/traffic_ways.js"
import { thing_of } from "game/traffic/traffic_drivers.js"
import { TRAM } from "game/road/traffic_kinds.js"

// the gas pressed this long (seconds) without moving this far (metres) is stuck: longer while the car has some speed, it may be moving off
const PATIENCE = 1.4
const PATIENCE_MOVING_OFF = 4
const PATIENCE_WITH_CARS = 6
const PATIENCE_OF_TRAMS = 4
const MOVED = 0.6
const PRESSED = 0.1
const STANDS = 0.3
// after a search for a place that found none, seconds until the next
const RESTS = 3
// from its middle this far past another vehicle's half length that one may be what holds it, metres
const BESIDE = 3.2
// seconds until the picture is dark, and until it is back
const DARKENS = 0.22
const LIGHTENS = 0.45
// a lane is looked for as far as this, metres; not right at its start or before its end
const REACH = 300
const AFTER_START = 3
const BEFORE_END = 14
// half a turn of the car counts for so many metres, and so does each metre up or down
const TURN_WORTH = 16
const HEIGHT_WORTH = 8
// metres kept free between it and the others on the street
const APART = 5
// a vehicle ahead stands in the car's way or the one beside it when it is no farther to the side than this, metres
const BESIDE_LANES = 5

export function stuck_start() {
	return { x: 0, z: 0, waited: 0, rests: 0, back: undefined, since: 0, place: undefined, dark: 0 }
}

export function stuck_step(stuck, car, driver, delta, road, boxes, find) {
	const next = { ...stuck, place: undefined, rests: Math.max(0, stuck.rests - delta) }
	const pressing = driver.gas > PRESSED && driver.brake < PRESSED && car.engine === "running" && car.gear !== "P"
	const moved = Math.hypot(car.place[0] - stuck.x, car.place[2] - stuck.z) > MOVED
	if (stuck.back !== undefined) {
		// on its way back
		next.since = stuck.since + delta
		next.dark = next.since < DARKENS ? next.since / DARKENS : Math.max(0, 1 - (next.since - DARKENS) / LIGHTENS)
		if (stuck.since < DARKENS && next.since >= DARKENS) {
			next.place = stuck.back
		} else if (next.since > DARKENS + LIGHTENS) {
			next.back = undefined
			next.waited = 0
		} else {
			// it gets dark, or light again
		}
	} else if (stuck.rests === 0 && car.gear !== "P" && driver.brake < PRESSED && Math.abs(car.speed) < STANDS && boxes.some(is_held_up)) {
		next.back = find()
		next.since = 0
		next.waited = 0
		next.rests = RESTS
	} else if (moved || !pressing) {
		next.x = car.place[0]
		next.z = car.place[2]
		next.waited = 0
	} else {
		next.waited = stuck.waited + delta
		if (next.waited > patience_with(car, boxes)) {
			next.back = find()
			next.since = 0
			// without a place to go to it is asked again later
			next.waited = 0
		} else {
			// it may get free yet, or another car holds it
		}
	}
	return next
}

function patience_with(car, boxes) {
	const alone = Math.abs(car.speed) < STANDS ? PATIENCE : PATIENCE_MOVING_OFF
	return boxes.some((box) => is_beside(car, box)) ? PATIENCE_WITH_CARS : alone
}

function is_beside(car, box) {
	return Math.hypot(box.x - car.place[0], box.z - car.place[2]) < box.half_long + BESIDE
}

// whether the player's car has kept another vehicle from going on for so long that it does not come free by itself
function is_held_up({ vehicle }) {
	return vehicle.held > (vehicle.kind === TRAM ? PATIENCE_OF_TRAMS : PATIENCE_WITH_CARS)
}

// a lane's places, worst last: [{ x, y, z, heading, worth }]
function places_on(path, car, places) {
	for (let index = Math.ceil(AFTER_START / path.step); index < path.x.length - Math.ceil(BEFORE_END / path.step); index += 2) {
		const x = path.x[index]
		const z = path.z[index]
		const away = Math.hypot(x - car.place[0], z - car.place[2])
		if (away < REACH) {
			const heading = Math.atan2(path.x[index + 1] - x, z - path.z[index + 1]) * 180 / Math.PI
			const turned = Math.abs(((heading - car.heading) % 360 + 540) % 360 - 180)
			const y = path.y?.[index]
			const climbs = y === undefined ? 0 : Math.abs(y - car.place[1])
			places.push({ x, y, z, heading: (heading + 360) % 360, worth: away + turned / 180 * TURN_WORTH + climbs * HEIGHT_WORTH })
		} else {
			// too far off
		}
	}
}

// says of a place whether it lies past a vehicle that stands before the car, in its lane or the one beside: nobody is carried over a queue
function past_the_next(boxes, car) {
	const way = car.heading * Math.PI / 180
	const ahead = (one) => (one.x - car.place[0]) * Math.sin(way) - (one.z - car.place[2]) * Math.cos(way)
	const aside = (one) => (one.x - car.place[0]) * Math.cos(way) + (one.z - car.place[2]) * Math.sin(way)
	const nearest = Math.min(Infinity, ...boxes.filter((box) => ahead(box) > 0 && Math.abs(aside(box)) < BESIDE_LANES).map(ahead))
	return (place) => ahead(place) > nearest
}

export function place_back(road, traffic, car) {
	const places = []
	for (const path of traffic?.ways?.paths ?? []) {
		const near = car.place[0] > path.low[0] - REACH && car.place[0] < path.high[0] + REACH && car.place[2] > path.low[1] - REACH && car.place[2] < path.high[1] + REACH
		if (path.kind === LANE && near) {
			places_on(path, car, places)
		} else {
			// a way through a crossing, the tram's track, or another part of the city
		}
	}
	places.sort((one, two) => one.worth - two.worth)
	const boxes = (traffic?.vehicles ?? []).map(function wider(vehicle) {
		const thing = thing_of(vehicle)
		return { ...thing, half_long: thing.half_long + APART, half_wide: thing.half_wide + 0.4 }
	})
	const is_past = past_the_next(boxes, car)
	const free = places.filter((place) => is_past(place) === false).find((place) => stands_free(road, boxes, place))
	const found = free ?? places.find((place) => stands_free(road, boxes, place))
	return found === undefined ? undefined : { x: found.x, y: found.y, z: found.z, heading: found.heading }
}

export function put_back(car, place) {
	return {
		...car, place: [place.x, place.y ?? car.place[1], place.z], heading: place.heading, speed: 0, events: [],
		car: { ...car.car, speed: 0 }, inside: { ...car.inside, ground: undefined, lane_side: undefined },
	}
}
