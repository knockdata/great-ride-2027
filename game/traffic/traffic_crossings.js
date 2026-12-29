// game/traffic/traffic_crossings.js — who may drive into a crossing (1223-6). A vehicle asks before its stop line and then holds its
// way through until its tail has left it; one that would run into another there is not let in (traffic_zones.js).
//
//   may_go(traffic, vehicle, through, away)      asks for the way through (its number), away metres before the line: true once held
//   check_held(traffic, vehicle)                 gives back what is left behind, and what a yellow light still lets one stop for
//   give_back_all(traffic, vehicle)              the vehicle is taken out of the game
//
// Given is a way when its light is green, there is room for the vehicle behind the crossing, no one on a way that meets it is in the
// way, no tram comes, and no one who goes first is about to come: the larger street before the smaller, straight on before a turn.
// Who stood at the line through the green, since the others kept coming, goes when it turns yellow and they stop. Of several who have
// waited long the one who has waited longest goes first; and for who waits in front of the player even one who already holds his way
// stops, as long as he can do so gently.
import { light_of, GREEN, YELLOW } from "game/traffic/traffic_lights.js"
import { take_hold, let_go, turn_for, who_first, NEITHER } from "game/road/traffic_zones.js"

// what still counts as a stop one can make for a yellow light, metres a second squared
const STOPPED_BY = 3.2
// after this many seconds at a line one goes into a smaller gap
const PATIENCE = 4
// and after this many the others let one in, unless they have waited longer themselves, or this long: who waits in vain for a place
// that never gets free holds nobody else
const LET_IN = 5
const LETS_NO_ONE = 25
// who goes at yellow stands this near the line, metres: one, not the whole queue behind it
const AT_THE_LINE = 3
// for who stands in front of the player each second counts for so many
const HURRIED = 8
// and who comes stops for him when so much braking is enough, metres a second squared
const GENTLY = 2.4
// a tram that stands at its stop for so many seconds more keeps nobody waiting
const STANDS_ON = 3

function needs_leave(ways, through) {
	const path = ways.paths[through]
	return path.meets.length > 0 || path.over.length > 0 || ways.paths[path.from].controller >= 0
}

function is_green(traffic, lane) {
	return lane.controller < 0 || light_of(traffic.ways.controllers[lane.controller], lane.phase, traffic.time) === GREEN
}

// whether the light just turned yellow for one who found no gap while it was green
function goes_last(traffic, lane, vehicle, away) {
	return lane.controller >= 0 && away < AT_THE_LINE && waited_by(traffic, vehicle) > PATIENCE && light_of(traffic.ways.controllers[lane.controller], lane.phase, traffic.time) === YELLOW
}

function is_before_player(traffic, vehicle) {
	return traffic.time - vehicle.before_player < 0.6
}

// how long one has waited, as the others see it
function waited_by(traffic, vehicle) {
	return vehicle.waited * (is_before_player(traffic, vehicle) ? HURRIED : 1)
}

// metres free at the start of the lane behind the crossing, without what others were already promised of it
function room_in(traffic, lane, vehicle) {
	let room = lane.long
	let empty = true
	for (const spot of traffic.on[lane.number]) {
		if (spot.vehicle !== vehicle && spot.rear >= 0) {
			room = Math.min(room, spot.rear + spot.vehicle.speed * 1.5)
			empty = false
		} else {
			// itself, or one that still has its promise
		}
	}
	// what is left of promises given back is not quite nothing
	return empty && traffic.promised[lane.number] < 0.01 ? 999 : room - traffic.promised[lane.number]
}

// whether a tram is on the part of its track this way runs over, or comes to it
function tram_comes(traffic, path, vehicle) {
	let comes = false
	for (const { track, from, to } of path.over) {
		for (const spot of traffic.on[track.path.number]) {
			const { speed, waited, halt } = spot.vehicle
			const near = from - Math.max(12, speed * 5)
			const asleep = speed < 0.3 && spot.front < from - 1 && (halt > STANDS_ON || waited > 5 && vehicle.waited > 5)
			comes = comes || spot.front > near && spot.rear < to + 1.5 && !asleep
		}
	}
	return comes
}

function importance(path) {
	return path.rank * 3 + (path.turn === 0 ? 2 : path.turn === 1 ? 1 : 0)
}

// whether the player is about to take a way that meets this one, and need not wait for it
function player_first(traffic, path) {
	return traffic.player_ways.some((number) => path.meets.includes(number) && importance(traffic.ways.paths[number]) >= importance(path))
}

// whether someone who goes first is about to come on a way that meets this one
function others_first(traffic, path, vehicle, away) {
	const { paths } = traffic.ways
	const mine = importance(path)
	let first = false
	for (const number of path.meets) {
		const other = paths[number]
		if (other.from !== path.from && importance(other) > mine && is_green(traffic, paths[other.from])) {
			for (const spot of traffic.on[other.from]) {
				const { route, speed, waits, waits_for } = spot.vehicle
				const left = paths[other.from].long - spot.front
				// who stands at the line only because someone is in his way goes as soon as he can; who lets others go first does not come
				const stands = waits && left < 3 && (waits_for === "someone crossing" || waits_for === "who goes first")
				const lets_go = waits && waits_for === "who waited longer"
				const comes = stands || speed > 1.5 && who_first(traffic, vehicle, path.number, away, number, spot.vehicle, -left) === NEITHER
				// who drives up behind one that waits stands there too
				first = first || route[0] === number && !lets_go && comes && is_next(traffic, spot.vehicle, paths[other.from])
			}
		} else {
			// it waits for us, or stands at red
		}
	}
	return first
}

// whether someone at the head of another line has waited long, and longer than this one, and so is let in before it
function lets_in(traffic, path, vehicle) {
	const waited = waited_by(traffic, vehicle)
	const into = traffic.urgent_into[path.to]
	const goes_before = (asked) => asked !== undefined && asked.through !== path.number && traffic.time - asked.at < 0.3 && asked.waited > waited
	return waited < LETS_NO_ONE && (goes_before(into) || path.meets.some((number) => goes_before(traffic.urgent[number])))
}

// one that has waited long asks to be let in: the others see it for a moment
function asks(traffic, vehicle, through, before) {
	const waited = waited_by(traffic, vehicle)
	return waited > LET_IN && !(before !== undefined && traffic.time - before.at < 0.3 && before.waited > waited) ? { at: traffic.time, waited, through, hurried: is_before_player(traffic, vehicle) } : before
}

// whether one who holds his way, so many metres before the line, gives it back for the player or someone who waits in front of him
function gives_way(traffic, vehicle, through, ahead) {
	const path = traffic.ways.paths[through]
	const is_asked = (asked) => asked !== undefined && asked.hurried && traffic.time - asked.at < 0.3
	return ahead > 2 + vehicle.speed * vehicle.speed / (2 * GENTLY) && (player_first(traffic, path) || path.meets.some((number) => is_asked(traffic.urgent[number])))
}

// whether everyone before the vehicle in the line is already on his way through: who stands behind one that waits holds nothing
function is_next(traffic, vehicle, lane) {
	let next = true
	for (const spot of traffic.on[lane.number]) {
		const other = spot.vehicle
		const before = other !== vehicle && spot.front <= lane.long && (vehicle.path !== lane.number || spot.front > vehicle.along)
		next = next && !(before && other.path === lane.number && other.waits)
	}
	return next
}

export function may_go(traffic, vehicle, through, away) {
	const { paths } = traffic.ways
	const path = paths[through]
	let go = !needs_leave(traffic.ways, through) || vehicle.holds.includes(through)
	if (!go) {
		const turn = turn_for(traffic, vehicle, through, away)
		// what it waits for, first to last
		vehicle.waits_for = ""
		const last = goes_last(traffic, paths[path.from], vehicle, away)
		if (!last && !is_green(traffic, paths[path.from])) {
			vehicle.waits_for = "light"
		} else if (!is_next(traffic, vehicle, paths[path.from])) {
			vehicle.waits_for = "who stands before it"
		} else if (lets_in(traffic, path, vehicle)) {
			vehicle.waits_for = "who waited longer"
		} else if (turn === undefined) {
			vehicle.waits_for = "someone crossing"
			traffic.urgent[through] = asks(traffic, vehicle, through, traffic.urgent[through])
		} else if (room_in(traffic, paths[path.to], vehicle) <= vehicle.long + 1.5) {
			vehicle.waits_for = "room behind it"
			traffic.urgent_into[path.to] = asks(traffic, vehicle, through, traffic.urgent_into[path.to])
		} else if (tram_comes(traffic, path, vehicle)) {
			vehicle.waits_for = "tram"
		} else if (player_first(traffic, path)) {
			vehicle.waits_for = "the player"
		} else if (others_first(traffic, path, vehicle, away)) {
			vehicle.waits_for = "who goes first"
			traffic.urgent[through] = asks(traffic, vehicle, through, traffic.urgent[through])
		} else {
			// nothing
		}
		if (vehicle.waits_for === "") {
			take_hold(traffic, vehicle, through, turn)
			traffic.promised[path.to] += vehicle.long + 2
			vehicle.last = last ? through : -1
			go = true
		} else {
			// it waits at the line
		}
		vehicle.waits = !go
	} else {
		// held already, or nothing meets there
		vehicle.waits = false
	}
	return go
}

function give_back(traffic, vehicle, through) {
	let_go(traffic, vehicle, through)
	traffic.promised[traffic.ways.paths[through].to] = Math.max(0, traffic.promised[traffic.ways.paths[through].to] - vehicle.long - 2)
}

export function give_back_all(traffic, vehicle) {
	for (const through of vehicle.holds) {
		give_back(traffic, vehicle, through)
	}
}

export function check_held(traffic, vehicle) {
	const { paths, controllers } = traffic.ways
	for (const through of vehicle.holds) {
		let ahead = paths[vehicle.path].long - vehicle.along
		let coming = false
		for (let index = 0; index < vehicle.route.length && !coming; index += 1) {
			coming = vehicle.route[index] === through
			ahead += coming ? 0 : paths[vehicle.route[index]].long
		}
		const lane = paths[paths[through].from]
		if (coming && (ahead > 1 && vehicle.waited > 2 || gives_way(traffic, vehicle, through, ahead))) {
			// it stands in the line, or lets someone in: others may go
			give_back(traffic, vehicle, through)
		} else if (coming && lane.controller >= 0) {
			const light = light_of(controllers[lane.controller], lane.phase, traffic.time)
			if (light !== GREEN && vehicle.last !== through && ahead > 0.4 && ahead > vehicle.speed * vehicle.speed / (2 * STOPPED_BY) + 0.4) {
				give_back(traffic, vehicle, through)
			} else {
				// it goes on
			}
		} else if (!coming && !is_on(traffic, vehicle, through)) {
			give_back(traffic, vehicle, through)
		} else {
			// it is on its way through
		}
	}
}

// whether any of the vehicle still stands on a way
function is_on(traffic, vehicle, through) {
	const { paths } = traffic.ways
	let on = vehicle.path === through
	let behind = vehicle.long - vehicle.along
	for (let index = 0; index < vehicle.trail.length && !on && behind > 0; index += 1) {
		on = vehicle.trail[index] === through
		behind -= paths[vehicle.trail[index]].long
	}
	return on
}
