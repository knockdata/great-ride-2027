// game/car/drive.js — the driving itself (1223-6): the car on its road, a step at a time, no drawing and no sound. The
// machine is car.js; here are the ground, what the car meets, the signals, eyes and habits.
//
//   drive_start(options)                              options: { start: { x, z, heading }, country (its signs) }
//   room_for(road, start)                             the start, moved to the nearest place on its street where the car stands
//                                                     free of all that is solid; undefined where there is none
//   stands_free(road, boxes, place)                   whether a car has room at { x, z, heading }
//   drive_step(state, driver, delta, numbers, road, boxes, ways)   the next state; driver: hands.js; road: road.js (undefined while it
//                                                     is not read yet: flat road everywhere); boxes: the other vehicles near by
//                                                     (traffic.js boxes_of), as solid as walls; left out there are none; ways: the lanes
//                                                     (traffic_ways.js ways_of) it is slowed and led along in bends; left out it is not
//
// The world is the city's (game/city/city.js): metres, x east, y up over the sea, z south of the well on Stortorget. A
// heading is degrees clockwise from north.
// state: { time, place: [x, y, z] (the car's middle, on the ground), heading, pitch (+ nose up), roll (+ right side down; its
// body with the ground's, degrees), speed (metres a second, negative backwards), wheel (the steering wheel, degrees, + to the
// right), engine ("off", "starting", "running"), turns (the engine's, a minute), gear ("P", "R", "D"), gear_number (1 to 7),
// gas, brake (0 to 1), temperature (of its coolant, degrees C), fuel (0 to 1), signal (-1, 0, 1), signal_lit (its lamp now),
// look, look_up (the driver's eyes: turned, raised,
// degrees), sliding (the tyres let go), slip (0 to 1: how near or past what they hold, for the squeal), street (its name), limit (km an hour),
// country (whose signs stand there: "Sweden", "China"), trip (metres), habits ({ said: "good", "no look", "no signal" or undefined, at }), bumped_at, bump (the speed of the knock into the thing, metres a second),
// events: [what happened in this step: "start", "running", "stop", "stall" (never yet), "bump", "kerb", "tick", "tock",
// "shift", "slide", "signal_off" (the car put the signal out by itself: the stalk goes back to 0)] }
// The rest (car, inside) is the step's own.
import { ground_at, kind_at, street_at, NOTHING, PAVEMENT, SOLID, STOREY, WATER } from "game/road/road.js"
import { car_start, engine_step, speed_step, steer_step, body_step, GRAVITY } from "game/car/car.js"
import { lane_bend } from "game/car/lane_help.js"
import { feet_of, lane_beside, led_along, on_the_road } from "game/road/kerb.js"
import { helped_feet } from "game/car/brake_help.js"
import { way_start, way_step, slowed } from "game/car/way_ahead.js"

// the car's outline, metres either side of its middle
const HALF_LONG = 2.25
const HALF_WIDE = 0.92
// while it drives it is as narrow as this to all it could brush against, and the other vehicles are so much narrower: a mirror that
// would touch is let pass (1223-6: "it is too easy to bump into the road or other cars")
export const BRUSHES = 0.78
export const OTHERS_GIVE = 0.12
// where its wheels stand, ahead of its middle and behind it; to its sides: kerb.js
const AXLE = 1.35
// a wheel's ground is at most so far over or under the car's middle, metres: a slope of 40 % is felt, a wall is not
const WHEEL_REACH = 0.6
// a touch slower than this is no knock, metres a second
const SOFT = 0.9
// the kerb's help ends when it has turned the car back so far against the wheel, degrees; it begins anew once the wheel is let back so far
const INSISTS = 20
const LETS_GO = 0.3
// a wheel that runs along a kerb's edge climbs it once: it has to be off the pavement this long before it can climb again, seconds
const KERB_AGAIN = 1.2
// a step is cut so the car never moves further than this at once: nothing thin is jumped over
const MOVE_AT_MOST = 0.2
// how far a start is moved to where the car has room, along its street and to its side (metres)
const ROOM_ALONG = 24
const ROOM_ASIDE = 3

// a post, a bollard or a trunk before the car is no wall: it slips past as far as this to its side, at this speed at most (metres,
// metres a second), once it has room so far on
const SLIPS_ASIDE = 1.2
const SLIPS_BY = 0.15
const SLIPS_AT = 2.5
const PAST_IT = 0.6

const OUTLINE = outline(HALF_WIDE)
const NARROW = outline(BRUSHES)
const ROOMS = rooms()

// points round the car close enough that a tree trunk or a post cannot slip between them
function outline(half_wide) {
	const points = []
	for (let number = 0; number <= 12; number++) {
		const long = -HALF_LONG + HALF_LONG * 2 * number / 12
		points.push([long, -half_wide])
		points.push([long, half_wide])
	}
	for (let number = 1; number < 5; number++) {
		const side = -half_wide + half_wide * 2 * number / 5
		points.push([HALF_LONG, side])
		points.push([-HALF_LONG, side])
	}
	return points
}

// a start has these places before it free as well, metres ahead; it is looked for along its lane, the nearest first, as long as that
// lies no farther to the side than this, metres, and has turned no more than this, degrees
const DRIVES_OFF = [0, 3, 6]
const ALONG = [0, -2, 2, -4, 4, -6, 6, -8, 8, -10, 10, -12, 12, -16, 16, -20, 20]
const IN_LANE = 2.5
const TURNED_MOST = 40

// the places round a start, [ahead, to the right], the nearest first: a step to the side counts for two along the street
function rooms() {
	const places = []
	for (let ahead = -ROOM_ALONG; ahead <= ROOM_ALONG; ahead += 1) {
		for (let side = -ROOM_ASIDE; side <= ROOM_ASIDE; side += 0.5) {
			places.push([ahead, side])
		}
	}
	return places.sort((one, other) => Math.hypot(one[0], one[1] * 2) - Math.hypot(other[0], other[1] * 2))
}

// the place on the start's lane so many metres on, looking along it; undefined where the lane ends or turns away
function on_from(road, start, ahead) {
	const { x, z } = point_of(start.x, start.z, start.heading, ahead, 0)
	const there = street_at(road, x, z, start.heading, start.y)
	const turned = there === undefined ? 180 : Math.abs(((there.lane.heading - start.heading) % 360 + 540) % 360 - 180)
	return turned < TURNED_MOST && there.away < IN_LANE ? there.lane : undefined
}

export function room_for(road, start) {
	const is_free = (point) => hits({ road, boxes: [], y: start.y, outline: OUTLINE }, point.x, point.z, start.heading).length === 0
	const drives_off = (lane) => lane !== undefined && DRIVES_OFF.every(function free_there(far) {
		const point = point_of(lane.x, lane.z, lane.heading, far, 0)
		return hits({ road, boxes: [], y: lane.y, outline: OUTLINE }, point.x, point.z, lane.heading).length === 0
	})
	// best along its lane where the way before it is free too: nobody begins with his nose at a wall
	const lane = ALONG.map((ahead) => on_from(road, start, ahead)).find(drives_off)
	const beside = lane === undefined ? ROOMS.map(([ahead, side]) => point_of(start.x, start.z, start.heading, ahead, side)).find(is_free) : undefined
	const found = lane ?? beside
	return found === undefined ? undefined : { ...start, ...found }
}

export function stands_free(road, boxes, place) {
	return hits({ road, boxes: boxes_near(boxes, place.x, place.y, place.z), y: place.y, outline: OUTLINE }, place.x, place.z, place.heading).length === 0
}

export function drive_start(options) {
	const { start } = options
	const car = car_start()
	return {
		time: 0, place: [start.x, start.y ?? 0, start.z], heading: start.heading, pitch: 0, roll: 0, speed: 0, wheel: 0, engine: car.engine, turns: 0, gear: car.gear, gear_number: 1, gas: 0, brake: 0,
		temperature: car.temperature, fuel: car.fuel, signal: 0, signal_lit: false, look: 0, look_up: 0, sliding: false, slip: 0, street: "", limit: 30, country: options.country ?? "Sweden", trip: 0,
		habits: { said: undefined, at: -99 }, bumped_at: -99, bump: 0, events: [],
		car,
		inside: {
			ground: undefined, ground_pitch: 0, ground_roll: 0, pavement_at: [-9, -9, -9, -9], insisted: 0, stalk: 0, blink: 0, armed: false, 
			turning: false, straight: 0, looked_left: -99, looked_right: -99, signalled: 0, signalled_at: -99, lane_side: undefined, street_wait: 9,
			way: way_start(),
		},
	}
}

// a point of the car (long ahead of its middle, side to its right) in the world
function point_of(x, z, heading, long, side) {
	const way = heading * Math.PI / 180
	return { x: x + Math.sin(way) * long + Math.cos(way) * side, z: z - Math.cos(way) * long + Math.sin(way) * side }
}

// the vehicles near a place, on the same storey
function boxes_near(boxes, x, y, z) {
	return boxes.filter((box) => Math.hypot(box.x - x, box.z - z) < box.half_long + 6 && !(Math.abs(box.y - y) > STOREY))
}

// another vehicle as the car meets it while it drives
function narrower(box) {
	return { ...box, half_wide: box.half_wide - OTHERS_GIVE }
}

// whether a place is in another vehicle: boxes [{ x, z, way_x, way_z, half_long, half_wide }]
function in_a_box(boxes, x, z) {
	return boxes.some((box) => Math.abs((x - box.x) * box.way_x + (z - box.z) * box.way_z) < box.half_long && Math.abs((z - box.z) * box.way_x - (x - box.x) * box.way_z) < box.half_wide)
}

// solid: { road, boxes, y (about how high the car is), outline (its points) }, all that stands in the car's way: where the ground ends
// is as solid as a wall
function stops(solid, x, z) {
	const kind = solid.road === undefined ? undefined : kind_at(solid.road, x, z, solid.y)
	return kind === SOLID || kind === WATER || kind === NOTHING || in_a_box(solid.boxes, x, z)
}

// the points of the car's outline that are inside something
function hits(solid, x, z, heading) {
	const found = []
	if (solid.road !== undefined || solid.boxes.length > 0) {
		for (const [long, side] of solid.outline) {
			const point = point_of(x, z, heading, long, side)
			if (stops(solid, point.x, point.z)) {
				found.push(point)
			}
		}
	}
	return found
}

// which way a wall faces at the points that met it: towards what is free round them
function wall_normal(solid, points, fallback_x, fallback_z) {
	let sum_x = 0
	let sum_z = 0
	for (const point of points) {
		for (let number = 0; number < 16; number++) {
			const angle = number / 16 * Math.PI * 2
			for (const far of [0.3, 0.7]) {
				if (!stops(solid, point.x + Math.cos(angle) * far, point.z + Math.sin(angle) * far)) {
					sum_x += Math.cos(angle)
					sum_z += Math.sin(angle)
				}
			}
		}
	}
	const length = Math.hypot(sum_x, sum_z)
	return length > 0.001 ? { x: sum_x / length, z: sum_z / length } : { x: fallback_x, z: fallback_z }
}

// the shorter way round from one heading to another, degrees
function between_headings(from, to) {
	return ((to - from) % 360 + 540) % 360 - 180
}

// a knock at this speed, metres a second: scraping along does not knock at every step
function bumped(next, speed) {
	if (next.time - next.bumped_at > 0.4 || speed > next.bump + 1.5) {
		next.bumped_at = next.time
		next.bump = speed
		next.events.push("bump")
		next.car.dip_speed -= Math.min(1, speed / 8) * 25
	}
}

// how far to its right (left: less than 0) a car has to go to get past what it met; 0: that is a wall, or another vehicle
function way_past(solid, next, heading, found) {
	let past = 0
	const ahead = next.car.speed < 0 ? -PAST_IT : PAST_IT
	if (!found.some((point) => in_a_box(solid.boxes, point.x, point.z))) {
		for (let far = SLIPS_BY; far <= SLIPS_ASIDE && past === 0; far += SLIPS_BY) {
			for (const side of [far, -far]) {
				const beside = point_of(next.place[0], next.place[2], heading, 0, side)
				const further = point_of(next.place[0], next.place[2], heading, ahead, side)
				if (past === 0 && hits(solid, beside.x, beside.z, heading).length === 0 && hits(solid, further.x, further.z, heading).length === 0) {
					past = side
				}
			}
		}
	}
	return past
}

// the car met something on its way to a new pose: along it at a small angle, past it when it is narrow, stopped at a wall
function meet(next, solid, x, z, heading, found, move_x, move_z, numbers) {
	const length = Math.max(0.0001, Math.hypot(move_x, move_z))
	const ahead_x = move_x / length
	const ahead_z = move_z / length
	const normal = wall_normal(solid, found, -ahead_x, -ahead_z)
	const into = -(ahead_x * normal.x + ahead_z * normal.z)
	const speed = Math.abs(next.car.speed)
	const before = hits(solid, next.place[0], next.place[2], next.heading).length
	// moving away from it, or out of something it already stood in, is always let
	const freeing = before > 0 && found.length <= before && into <= 0
	let done = false
	if (freeing) {
		next.place = [x, next.place[1], z]
		next.heading = heading
		done = true
	} else if (into < Math.sin(numbers.slide_angle * Math.PI / 180)) {
		// what is left of the move runs along the wall, and the car turns to run along it
		const along_x = move_x + normal.x * into * length
		const along_z = move_z + normal.z * into * length
		const wanted = Math.atan2(along_x, -along_z) * 180 / Math.PI + (next.car.speed < 0 ? 180 : 0)
		const turned = next.heading + between_headings(next.heading, wanted) * Math.min(1, length * 1.5)
		for (const out of [0, 0.03, 0.08, 0.15]) {
			const side_x = next.place[0] + along_x + normal.x * out
			const side_z = next.place[2] + along_z + normal.z * out
			for (const way of [turned, next.heading]) {
				if (!done && hits(solid, side_x, side_z, way).length === 0) {
					next.place = [side_x, next.place[1], side_z]
					next.heading = way
					done = true
				}
			}
		}
		if (done) {
			next.car.speed *= 1 - Math.max(0, into) * 0.15
			if (into * speed > SOFT) {
				bumped(next, into * speed)
			}
		}
	}
	if (!done) {
		if (speed > SOFT) {
			bumped(next, speed)
		}
		const past = way_past(solid, next, heading, found)
		const aside = point_of(next.place[0], next.place[2], heading, 0, Math.sign(past) * Math.min(Math.abs(past), length))
		if (past !== 0 && hits(solid, aside.x, aside.z, next.heading).length === 0) {
			next.place = [aside.x, next.place[1], aside.z]
			next.car.speed = Math.sign(next.car.speed) * Math.min(speed, SLIPS_AT)
		} else {
			next.car.speed = 0
		}
	}
}

// the car moved on by one short piece of the step
function move(next, solid, path, delta, numbers) {
	const distance = next.car.speed * delta
	const heading = next.heading + distance * path.curvature * 180 / Math.PI
	// its middle goes between where the front and the back wheels point
	const way = (next.heading + Math.atan(Math.tan(path.front) * 0.5) * 180 / Math.PI) * Math.PI / 180
	const move_x = Math.sin(way) * distance
	const move_z = -Math.cos(way) * distance
	const x = next.place[0] + move_x
	const z = next.place[2] + move_z
	if (distance !== 0) {
		const found = hits(solid, x, z, heading)
		if (found.length === 0) {
			next.place = [x, next.place[1], z]
			next.heading = heading
			next.trip += Math.abs(distance)
		} else {
			meet(next, solid, x, z, heading, found, move_x, move_z, numbers)
		}
	}
}

// a kerb met at a small angle leads the car along it, where there is room for that and as long as the driver lets it: who keeps the
// wheel far over against it means to get over the edge (turning round over a tram's bed); never where the car does not steer itself (keys.js)
function lead(next, solid, road, driver, delta, numbers) {
	const inside = next.inside
	const led = road === undefined || driver.aided === 0 || inside.insisted > INSISTS ? undefined : led_along(road, next, delta, numbers)
	const against = led !== undefined && led.turn * driver.wheel < 0 ? Math.abs(led.turn) : 0
	inside.insisted = Math.abs(driver.wheel) < LETS_GO ? 0 : inside.insisted + against
	if (led !== undefined) {
		const x = next.place[0] + led.x
		const z = next.place[2] + led.z
		const heading = next.heading + led.turn
		if (hits(solid, x, z, heading).length === 0) {
			next.place = [x, next.place[1], z]
			next.heading = heading
		} else {
			// something stands there: the kerb is climbed
		}
	} else {
		// no kerb near, or it is met steeply
	}
}

// the wheels' heights, one whose ground is another level's (the top of a cutting's wall beside the car, the street under a deck's edge)
// as high as the ground under the car's middle
export function stands_at(heights, middle) {
	return heights.map((height) => Math.abs(height - middle) > WHEEL_REACH ? middle : height)
}

// the height of the ground under each wheel: front left, front right, back left, back right
export function ground_under(road, x, z, heading, y, feet) {
	const wheels = [[AXLE, -feet], [AXLE, feet], [-AXLE, -feet], [-AXLE, feet]].map(([along, across]) => point_of(x, z, heading, along, across))
	return stands_at(wheels.map((point) => ground_at(road, point.x, point.z, y)), ground_at(road, x, z, y))
}

// the four wheels on the ground: its height and slope, and a knock when one climbs a kerb
function stand_on(next, road, delta, numbers) {
	const inside = next.inside
	const feet = feet_of(numbers)
	const wheels = [[AXLE, -feet], [AXLE, feet], [-AXLE, -feet], [-AXLE, feet]]
	const heights = road === undefined ? [0, 0, 0, 0] : ground_under(road, next.place[0], next.place[2], next.heading, next.place[1], feet)
	const climbed = []
	for (let number = 0; number < 4; number++) {
		const point = point_of(next.place[0], next.place[2], next.heading, wheels[number][0], wheels[number][1])
		const pavement = road !== undefined && kind_at(road, point.x, point.z, next.place[1]) === PAVEMENT
		if (pavement && next.time - inside.pavement_at[number] > KERB_AGAIN && inside.ground !== undefined && Math.abs(next.car.speed) > 0.2) {
			climbed.push(number)
		}
		inside.pavement_at[number] = pavement ? next.time : inside.pavement_at[number]
	}
	const lane = climbed.length > 0 ? lane_beside(road, next) : undefined
	if (climbed.some((number) => on_the_road(road, lane, wheels[number][0], next.place[1]))) {
		const hard = Math.min(1, Math.abs(next.car.speed) / 8)
		next.car.speed *= 1 - numbers.kerb_loss * Math.min(1, climbed.length / 2)
		next.car.dip_speed += (climbed[0] < 2 ? 1 : -1) * (4 + hard * 14)
		next.car.lean_speed += (climbed[0] % 2 === 0 ? 1 : -1) * (3 + hard * 10)
		next.events.push("kerb")
	}
	const ground = (heights[0] + heights[1] + heights[2] + heights[3]) / 4
	const pitch = Math.atan((heights[0] + heights[1] - heights[2] - heights[3]) / 2 / (AXLE * 2)) * 180 / Math.PI
	const roll = Math.atan((heights[0] + heights[2] - heights[1] - heights[3]) / 2 / (feet * 2)) * 180 / Math.PI
	const follow = inside.ground === undefined ? 1 : 1 - Math.exp(-delta / 0.07)
	inside.ground = inside.ground === undefined ? ground : inside.ground + (ground - inside.ground) * follow
	inside.ground_pitch += (pitch - inside.ground_pitch) * follow
	inside.ground_roll += (roll - inside.ground_roll) * follow
}

// the blinking lamp, and its going out once the wheel comes back after a turn
function signal_step(next, driver, delta, numbers) {
	const inside = next.inside
	if (driver.signal !== inside.stalk) {
		inside.stalk = driver.signal
		next.signal = driver.signal
		inside.blink = 0
		inside.armed = false
	}
	if (next.signal !== 0) {
		if (driver.wheel * next.signal > 0.35 && Math.abs(next.speed) > 0.5) {
			inside.armed = true
		} else if (inside.armed && driver.wheel * next.signal < 0.1) {
			next.signal = 0
			next.events.push("signal_off")
		}
	}
	let lit = false
	if (next.signal !== 0) {
		lit = inside.blink % (60 / numbers.blinks) < 30 / numbers.blinks
		inside.blink += delta
	}
	if (lit !== next.signal_lit) {
		next.events.push(lit ? "tick" : "tock")
		next.signal_lit = lit
	}
}

// the driver's eyes: turned, raised
function eyes_step(next, driver, delta, numbers) {
	const turn = numbers.head_turn / Math.max(0.01, numbers.head_seconds) * delta
	next.look += Math.max(-turn, Math.min(turn, driver.look * numbers.head_turn - next.look))
	next.look_up += (driver.look_up * numbers.eyes_raise - next.look_up) * (1 - Math.exp(-delta / 0.12))
}

// what was done before turning towards a side: looked, then signalled. alone: the phone itself shows the road, and no head is
// turned there (hands.js), so no look is asked for
function judge(next, side, alone, numbers) {
	const inside = next.inside
	const looked = alone === true || next.time - (side < 0 ? inside.looked_left : inside.looked_right) <= numbers.look_before
	const signalled = inside.signalled === side && next.time - inside.signalled_at < 1
	let said = "good"
	if (!looked) {
		said = "no look"
	} else if (!signalled) {
		said = "no signal"
	}
	next.habits = { said, at: next.time }
}

// a turn begins when the wheel goes far over, a change of lane when the nearest lane becomes the one beside
function habits_step(next, driver, lane_change, delta, numbers) {
	const inside = next.inside
	if (driver.look < -0.5) {
		inside.looked_left = next.time
	}
	if (driver.look > 0.5) {
		inside.looked_right = next.time
	}
	if (next.signal !== 0) {
		inside.signalled = next.signal
		inside.signalled_at = next.time
	}
	const moving = next.speed > 1
	if (!inside.turning && moving && Math.abs(driver.wheel) > numbers.turn_wheel) {
		inside.turning = true
		inside.straight = 0
		judge(next, Math.sign(driver.wheel), driver.alone, numbers)
	} else if (!inside.turning && moving && lane_change !== 0) {
		judge(next, lane_change, driver.alone, numbers)
	}
	inside.straight = Math.abs(driver.wheel) < 0.15 ? inside.straight + delta : 0
	if (inside.straight > 1) {
		inside.turning = false
	}
}

// the street under the car, asked a few times a second; -1 or 1 when the car has just crossed to the lane beside
function street_step(next, road, delta) {
	const inside = next.inside
	let change = 0
	inside.street_wait += delta
	if (road !== undefined && inside.street_wait >= 0.1) {
		inside.street_wait = 0
		const found = street_at(road, next.place[0], next.place[2], next.heading, next.place[1])
		if (found !== undefined) {
			const way = found.lane.heading * Math.PI / 180
			// metres to the right of the lane's middle
			const side = (next.place[0] - found.lane.x) * Math.cos(way) + (next.place[2] - found.lane.z) * Math.sin(way)
			const along = Math.abs(between_headings(next.heading, found.lane.heading)) < 20
			const last = inside.lane_side
			if (along && last !== undefined && found.name === next.street && Math.abs(side - last) > 2 && Math.abs(side - last) < 5) {
				change = side < last ? 1 : -1
			}
			inside.lane_side = along ? side : undefined
			next.street = found.name
			next.limit = found.limit
		} else {
			next.street = ""
			inside.lane_side = undefined
		}
	}
	return change
}

export function drive_step(state, driver, delta, numbers, road, boxes, ways) {
	const next = { ...state, time: state.time + delta, events: [], car: { ...state.car }, inside: { ...state.inside, pavement_at: [...state.inside.pavement_at] } }
	const car = next.car
	const inside = next.inside
	const others = (boxes ?? []).map(narrower)
	const solid = { road, boxes: boxes_near(others, state.place[0], state.place[1], state.place[2]), y: state.place[1], outline: NARROW }
	inside.way = way_step(inside.way, ways, state, driver, delta, numbers)
	engine_step(car, slowed(helped_feet(state, driver, others, numbers), inside.way, numbers), delta, numbers, next.events)
	const { grip } = numbers
	const speed_before = car.speed
	const slope = inside.ground_pitch * Math.PI / 180
	car.speed = speed_step(car, slope, grip, delta, numbers)
	// what the body feels: the change of speed, without the slope that only tilts it
	const pushed = (car.speed - speed_before) / delta
	const helped = (lane_bend(road, state, driver.wheel, numbers) * (1 - inside.way.leads) + inside.way.helped) * driver.aided
	const path = steer_step(car, driver, helped, grip, delta, numbers)
	if (path.sliding && !state.sliding) {
		next.events.push("slide")
	}
	next.sliding = path.sliding
	const cornering = car.speed * car.speed * Math.abs(path.curvature) / (grip * GRAVITY)
	const locking = car.brake > 0.92 && Math.abs(car.speed) > 3 ? 0.4 : 0
	next.slip = path.sliding ? 1 : Math.max(locking, Math.min(1, Math.max(0, (cornering - 0.85) * 4)))
	const pieces = Math.max(1, Math.ceil(Math.abs(car.speed) * delta / MOVE_AT_MOST))
	for (let piece = 0; piece < pieces; piece++) {
		move(next, solid, path, delta / pieces, numbers)
	}
	lead(next, solid, road, driver, delta, numbers)
	stand_on(next, road, delta, numbers)
	body_step(car, Math.max(-GRAVITY, Math.min(GRAVITY, pushed)), car.speed * car.speed * path.curvature, delta, numbers)
	next.place = [next.place[0], inside.ground, next.place[2]]
	next.heading = (next.heading % 360 + 360) % 360
	next.pitch = inside.ground_pitch + car.dip
	next.roll = inside.ground_roll + car.lean
	next.speed = car.speed
	next.wheel = car.wheel
	next.engine = car.engine
	next.turns = car.turns
	next.gear = car.gear
	next.gear_number = car.gear_number
	next.gas = car.gas
	next.brake = car.brake
	next.temperature = car.temperature
	next.fuel = car.fuel
	signal_step(next, driver, delta, numbers)
	eyes_step(next, driver, delta, numbers)
	const lane_change = street_step(next, road, delta)
	habits_step(next, driver, lane_change, delta, numbers)
	return next
}
