// game/traffic/traffic_drivers.js — what each driver on the street does (1223-6): keeps the distance, slows down for bends, stops for
// lights, who goes first, bus stops and the player's car, and goes round it when it stands still for long. Who rides at the street's
// edge does all this too, and is overtaken.
//
//   note_places(traffic)                       who stands on which path, for all the questions below
//   decide(traffic, vehicle, numbers)          vehicle.pull: how hard it pulls away or brakes now, metres a second squared
//   move(traffic, vehicle, delta)              the vehicle delta seconds later on its way, its wheels on the ground
//   touches(vehicle, thing, gives)             whether a vehicle's outline and a thing's lie in each other; gives: metres the vehicle is
//                                              taken narrower at each side, 0 when left out
//
// Distance is kept by the intelligent driver model (Treiber, Hennecke and Helbing 2000): a driver pulls away the less the nearer his
// speed is to the one he wants and the nearer the one before him is, counted by how fast he comes up to it.
// A thing is what may stand anywhere: the player's car, a tram, one that goes round the player: { x, z, way_x, way_z (the way it
// looks), half_long, half_wide, speed, vehicle }.
import { THROUGH, TRACK, point_on, fastest_at } from "game/road/traffic_ways.js"
import { may_go, check_held } from "game/traffic/traffic_crossings.js"
import { kept_by, is_crossed } from "game/road/traffic_zones.js"
import { light_of, GREEN } from "game/traffic/traffic_lights.js"
import { chance, is_edge, metres_to_line, ASIDE_SLOPE } from "game/traffic/traffic_vehicles.js"
import { TRAM } from "game/road/traffic_kinds.js"
import { ground_at, kind_at, ROAD, STOREY } from "game/road/road.js"
import { BRUSHES, OTHERS_GIVE } from "game/car/drive.js"

const HARDEST = -7.5
// who drives before the player pulls away so much harder, and keeps so much less behind the one before him
const BRISK = 1.4
// how far ahead a driver knows his way, metres
const KNOWN = 95
const BRAKED = 1.5
// a vehicle keeps this far from the player's car when it stands, so that it has room to go round it
const BEHIND_PLAYER = 4.6
const BESIDE = 0.32
// the middle of a tram cuts its bends, so beside one there has to be this much more room
const BENDS = 0.4
// two that come towards each other, each in its own lane, need less; and once both have stood for so many seconds, each waiting for
// the other, they pass however close it is
const FACING = 0.05
const STANDS_LONG = 3
const CLOSELY = -0.3
// and after so many seconds before the player's standing car one drives past it where it just fits
const SQUEEZES_AFTER = 4
const SQUEEZED = 0.06
// and where it does not fit, each with its nose in the other's way, it goes by all the same after so many seconds, its corner through
// the player's: so many metres more a second, at most
const PUSHES_AFTER = 5
const PUSHES = 0.3
const PUSHES_MOST = 1.2
// one that rides at the edge: tried places, metres right of the lane's middle, and what it needs of road there to its right
const HOMES = [1.45, 1.25, 1.05, 0.85, 0.65, 0.45, 0.2]
const RIDER_NEEDS = 0.5
const RIDER_LOOKS = [0, 2, 4, 6.5, 9, 12]
// who overtakes him leaves so many metres beside him, moves aside no further than this, so gently, and passes him so much faster at
// most, metres a second. Seconds of the way before it a driver looks at for it
const RIDER_ROOM = 0.75
const RIDER_ASIDE = 2.2
const RIDER_SLOPE = 0.1
const HOME_SLOPE = 0.2
const RIDER_PASSED_BY = 6
const RIDER_SECONDS = 4
// he is overtaken only while both roll, metres a second; with so many metres free before him, and no further looked than this
const RIDER_ROLLS = 1.5
const RIDER_BEFORE = 7
const RIDER_SEEN = 90
const PASSING_SPEED = 5
const PASSING_MOST = 4.3
// who waits in front of the player for room behind the crossing takes another way out after so many seconds
const NO_ROOM = 3
const front = { x: 0, z: 0 }
const back = { x: 0, z: 0 }
const here = { x: 0, z: 0 }

export function note_places(traffic) {
	const { on, ways } = traffic
	for (const number of traffic.touched) {
		on[number].length = 0
	}
	traffic.touched.length = 0
	// who rides at the edge is no one's leader in the lane: he is a thing beside it (traffic.js note_things)
	for (const vehicle of traffic.vehicles.filter((one) => one.kind.rides === undefined)) {
		note_vehicle(traffic, vehicle, on, ways.paths)
	}
}

// a vehicle on its path, and on those behind it that its tail still stands on
export function note_vehicle(traffic, vehicle, on, paths) {
	let number = vehicle.path
	let ahead = vehicle.along
	for (let index = 0; index < vehicle.spots.length && number !== undefined; index += 1) {
		const spot = vehicle.spots[index]
		spot.front = ahead
		spot.rear = ahead - vehicle.long
		on[number].push(spot)
		traffic.touched.push(number)
		number = spot.rear < 0 ? vehicle.trail[index] : undefined
		ahead += number === undefined ? 0 : paths[number].long
	}
}

// the intelligent driver model: how hard to pull with this gap to what goes at another speed
function pull_for(vehicle, wanted, gap, other_speed, least) {
	const { speed, gentle, brisk } = vehicle
	const eager = vehicle.eager * brisk
	const free = 1 - Math.pow(speed / Math.max(0.5, wanted), 4)
	const keep = least + Math.max(0, speed * vehicle.headway / brisk + speed * (speed - other_speed) / (2 * Math.sqrt(eager * gentle)))
	const near = keep / Math.max(0.15, gap)
	return Math.max(HARDEST, eager * Math.min(free, 1 - near * near))
}

// the paths on from here, chosen by chance, the ones that lead further more often; known for KNOWN metres
function choose_way(traffic, vehicle) {
	const { paths } = traffic.ways
	let ahead = paths[vehicle.path].long - vehicle.along
	for (const number of vehicle.route) {
		ahead += paths[number].long
	}
	let last = vehicle.route.length > 0 ? vehicle.route[vehicle.route.length - 1] : vehicle.path
	while (ahead < KNOWN && last >= 0) {
		const next = paths[last].next
		let sum = 0
		const shares = next.map(function share_of(number) {
			const path = paths[number]
			const narrow = vehicle.kind.roomy === true && !(path.wide && paths[path.kind === THROUGH ? path.to : number].wide)
			const reach = vehicle.kind.broad ? (path.wide ? path.reach_wide : 0.1) : path.reach
			// a street that ends is left to those who are there already
			const ended = path.next.length === 0 && !path.out || path.next.length > 0 && paths[path.next[0]].next.length === 0 && !paths[path.next[0]].out
			const shunned = number === vehicle.shuns && next.length > 1
			const rides = vehicle.kind.rides === undefined || is_edge(traffic, path.kind === THROUGH ? paths[path.to] : path) ? 1 : 0.0001
			const share = shunned ? 0 : rides * (path.turn === 0 ? 3 : 1) * reach * reach * reach * (1 + path.rank) * path.worth * (ended ? 0.01 : 1) * (narrow ? 0.1 : 1)
			sum += share
			return share
		})
		let left = next.length > 0 ? chance(traffic) * sum : 0
		let index = 0
		while (index < next.length - 1 && left > shares[index]) {
			left -= shares[index]
			index += 1
		}
		if (next.length > 0) {
			vehicle.route.push(next[index])
			ahead += paths[next[index]].long
			last = next[index]
		} else {
			last = -1
		}
	}
}

// who waits in front of the player for room behind the crossing takes another way out of his lane, if there is one
function take_another_way(traffic, vehicle) {
	const waits_there = vehicle.waits && vehicle.waits_for === "room behind it" && vehicle.waited > NO_ROOM && traffic.time - vehicle.before_player < 0.6
	if (waits_there && traffic.time - vehicle.turned_at > NO_ROOM) {
		vehicle.turned_at = traffic.time
		vehicle.shuns = vehicle.route[0]
		vehicle.route.length = 0
	} else {
		// he keeps his way
	}
}

// the place so many metres along the way, 0 being the vehicle's front, moved aside as it drives now
function ahead_at(traffic, vehicle, far, out) {
	const { paths } = traffic.ways
	let number = vehicle.path
	let along = vehicle.along + far
	let index = 0
	while (along > paths[number].long && index < vehicle.route.length) {
		along -= paths[number].long
		number = vehicle.route[index]
		index += 1
	}
	point_on(paths[number], Math.min(along, paths[number].long), out)
}

// metres of free way before a thing, at most reach; beside: how much wider than itself the vehicle needs its way
function free_before(traffic, vehicle, thing, reach, beside) {
	let free = reach
	const from_x = thing.x - vehicle.x
	const from_z = thing.z - vehicle.z
	const far = Math.hypot(from_x, from_z)
	if (far < reach + vehicle.long + thing.half_long && from_x * vehicle.way_x + from_z * vehicle.way_z > -thing.half_long - vehicle.long / 2) {
		const aside = vehicle.half_wide + beside
		// far off nothing but the steps up to it are looked at
		const first = Math.max(0, Math.floor(far - vehicle.long / 2 - thing.half_long - 12))
		let last_x = vehicle.x + vehicle.way_x * vehicle.long / 2
		let last_z = vehicle.z + vehicle.way_z * vehicle.long / 2
		for (let step = first; step < reach && free === reach; step += 1) {
			ahead_at(traffic, vehicle, step, here)
			if (vehicle.aside_wanted !== 0 || vehicle.aside !== 0) {
				const aside_there = vehicle.aside + Math.max(-vehicle.slope * step, Math.min(vehicle.slope * step, vehicle.aside_wanted - vehicle.aside))
				here.x -= vehicle.way_z * aside_there
				here.z += vehicle.way_x * aside_there
			} else {
				// in the middle of its lane
			}
			const x = here.x - thing.x
			const z = here.z - thing.z
			const along = x * thing.way_x + z * thing.way_z
			const across = z * thing.way_x - x * thing.way_z
			// the way's own half width lies along the thing by how much the two are turned
			const move_x = here.x - last_x
			const move_z = here.z - last_z
			const long = Math.max(0.01, Math.hypot(move_x, move_z))
			const turned = step === first ? Math.abs(vehicle.way_x * thing.way_z - vehicle.way_z * thing.way_x) : Math.abs(move_x * thing.way_z - move_z * thing.way_x) / long
			const straight = Math.sqrt(Math.max(0, 1 - turned * turned))
			if (Math.abs(along) < thing.half_long + aside * turned + 0.2 && Math.abs(across) < thing.half_wide + aside * straight + 0.1 * turned && !(Math.abs(here.y - thing.y) > STOREY)) {
				free = step
			} else {
				// free there
			}
			last_x = here.x
			last_z = here.z
		}
	} else {
		// far away, or behind
	}
	return free
}

// how much wider than itself a vehicle needs its way beside a thing
function room_beside(vehicle, thing) {
	const { vehicle: other } = thing
	const faces = other !== undefined && vehicle.way_x * thing.way_x + vehicle.way_z * thing.way_z < -0.9
	const bends = vehicle.kind === TRAM || other?.kind === TRAM ? BENDS : 0
	let room = BESIDE + bends
	if (other === undefined && vehicle.waited > SQUEEZES_AFTER && Math.abs(thing.speed) < 0.3) {
		room = SQUEEZED + bends - vehicle.pushes
	} else if (other === undefined) {
		room = BESIDE + bends - vehicle.pushes
	} else if (faces) {
		room = vehicle.waited > STANDS_LONG && other.waited > STANDS_LONG ? CLOSELY : FACING
	} else {
		// one that goes the same way, or crosses
	}
	return room
}

// how fast a thing goes the vehicle's way
function speed_along(vehicle, thing) {
	return Math.max(0, thing.speed * (thing.way_x * vehicle.way_x + thing.way_z * vehicle.way_z))
}

// everything along the way for as far as it takes to stop: who drives there, the lines, the bends. Answers the hardest pull it asks for
function look_ahead(traffic, vehicle, own_path) {
	const { paths } = traffic.ways
	const { speed } = vehicle
	const look = 12 + speed * vehicle.headway + speed * speed / (2 * 1.2)
	const asks = 9 + speed * 0.7 + speed * speed / (2 * BRAKED)
	let wanted = Math.min(vehicle.fastest, own_path.limit * vehicle.pace, fastest_at(own_path, vehicle.along))
	let start = -vehicle.along
	let number = vehicle.path
	let gap = 999
	let gap_speed = 0
	let line = 999
	let signal = 0
	for (let index = 0; number >= 0; index += 1) {
		const path = paths[number]
		if (start > 0) {
			const fastest = path.allowed[0]
			wanted = Math.min(wanted, Math.sqrt(fastest * fastest + 2 * BRAKED * start))
		} else {
			// where it is
		}
		if (path.turn !== 0 && start < 32) {
			signal = signal === 0 ? path.turn : signal
		} else {
			// straight on, or too early to say
		}
		for (const spot of traffic.on[number]) {
			const before = spot.vehicle !== vehicle && (start + spot.front > 0.01 || start + spot.front > -0.01 && spot.vehicle.number < vehicle.number)
			const free = spot.rear + start
			if (before && free < gap) {
				gap = free
				gap_speed = spot.vehicle.speed
			} else {
				// behind, or a nearer one is known
			}
		}
		if (path.kind === THROUGH) {
			// who goes before it through the crossing
			const kept = kept_by(traffic, vehicle, number)
			line = start + kept.line > -0.15 ? Math.min(line, start + kept.line) : line
			gap_speed = start + kept.rear < gap ? kept.speed : gap_speed
			gap = Math.min(gap, start + kept.rear)
		} else {
			// a lane
		}
		const end = start + path.long
		const next = index < vehicle.route.length ? vehicle.route[index] : -1
		if (next < 0) {
			// a street that ends: who comes there leaves the game once no one sees it
			line = path.kind === TRACK ? line : Math.min(line, end - 0.5)
			vehicle.leaves = index === 0 && end < 8
			number = -1
		} else if (end < asks && paths[next].from === number && !may_go(traffic, vehicle, next, Math.max(0, end))) {
			line = Math.min(line, end - 0.3)
			number = -1
		} else {
			start = end
			number = start < look ? next : -1
		}
	}
	vehicle.signal = signal
	const pull = Math.min(pull_for(vehicle, wanted, gap, gap_speed, vehicle.least), pull_for(vehicle, wanted, line, 0, 0.7))
	// past a line that is no longer held it goes on: it stands in the crossing
	return line < -0.2 ? pull_for(vehicle, wanted, gap, gap_speed, vehicle.least) : pull
}

// a bus or a tram stops where people wait: once at each stop, for some seconds
function halt_pull(traffic, vehicle, path) {
	let pull = vehicle.eager
	for (const stop of path.stops) {
		const away = stop - vehicle.along
		const known = path.number * 10000 + stop
		if (vehicle.halted !== known && away > -1 && away < 70) {
			pull = Math.min(pull, pull_for(vehicle, path.limit, away + 0.7, 0, 0.7))
			vehicle.signal = path.kind === TRACK ? 0 : 1
			if (away < 1.5 && vehicle.speed < 0.25) {
				vehicle.halted = known
				// a short one while the player waits behind it
				vehicle.halt = traffic.time - vehicle.before_player < 1 ? 3 + 3 * chance(traffic) : 8 + 9 * chance(traffic)
			} else {
				// still coming up to it
			}
		} else {
			// passed, or far
		}
	}
	return pull
}

// a tram's own lines: its lights, and who holds a way over its track
function track_pull(traffic, vehicle) {
	const track = traffic.ways.tracks.find((one) => one.path.number === vehicle.path)
	let pull = vehicle.eager
	const stops = vehicle.speed * vehicle.speed / (2 * 1.6)
	for (const { along, controller, phase } of track.lights) {
		const away = along - vehicle.along
		if (away > 0 && away < 90 && away > stops && light_of(traffic.ways.controllers[controller], phase, traffic.time) !== GREEN) {
			pull = Math.min(pull, pull_for(vehicle, track.path.limit, away, 0, 0.7))
		} else {
			// green, or past it
		}
	}
	for (const { through, from } of track.meets) {
		const away = from - 3 - vehicle.along
		if (away > -1 && away < 90 && is_crossed(traffic, through, vehicle.path)) {
			pull = Math.min(pull, pull_for(vehicle, track.path.limit, away, 0, 0.7))
		} else {
			// no one crosses
		}
	}
	return pull
}

// whether the way past something is free: road under both sides, and no one on it or coming; moves: what is passed moves on, and so do
// those before it
function may_pass(traffic, vehicle, aside, reach, slope, moves) {
	let free = true
	for (let step = 2; step < reach && free; step += 1.5) {
		ahead_at(traffic, vehicle, step, here)
		const aside_there = -Math.min(-aside, slope * step)
		const x = here.x - vehicle.way_z * aside_there
		const z = here.z + vehicle.way_x * aside_there
		for (const side of [-1, 1]) {
			const wide = side * (vehicle.half_wide + 0.2)
			free = free && kind_at(traffic.road, x - vehicle.way_z * wide, z + vehicle.way_x * wide, here.y) === ROAD
		}
		for (const other of traffic.vehicles) {
			if (other !== vehicle && free && !(Math.abs(other.y - here.y) > STOREY)) {
				const comes = other.way_x * vehicle.way_x + other.way_z * vehicle.way_z < 0.3
				const long = other.long / 2 + (comes ? 6 + other.speed * 6 : 2)
				const ahead = comes ? long - other.long / 2 : 0
				const from_x = x - other.x - other.way_x * ahead / 2
				const from_z = z - other.z - other.way_z * ahead / 2
				const along = Math.abs(from_x * other.way_x + from_z * other.way_z)
				const across = Math.abs(from_z * other.way_x - from_x * other.way_z)
				free = moves && !comes || !(along < other.long / 2 + ahead / 2 + 2 && across < other.half_wide + vehicle.half_wide + 0.4)
			} else {
				// itself, or on another storey
			}
		}
	}
	return free
}

// one that has waited long behind the player's standing car goes round it on its left, if that is easy
function pass_player(traffic, vehicle, thing, gap, numbers) {
	const { paths } = traffic.ways
	const path = paths[vehicle.path]
	const right_x = -vehicle.way_z
	const right_z = vehicle.way_x
	const waits = gap < 12 && vehicle.speed < 0.3 && Math.abs(thing.speed) < 0.3
	vehicle.behind_player = waits ? vehicle.behind_player + traffic.decided : 0
	if (vehicle.behind_player > (numbers.traffic_patience ?? 7) && vehicle.passing === 0 && !vehicle.kind.broad && path.next.length > 0) {
		ahead_at(traffic, vehicle, gap + thing.half_long, here)
		const turned = Math.abs(thing.way_x * right_x + thing.way_z * right_z)
		const half = thing.half_long * turned + thing.half_wide * Math.sqrt(Math.max(0, 1 - turned * turned))
		const aside = (thing.x - here.x) * right_x + (thing.z - here.z) * right_z - half - vehicle.half_wide - 0.45
		const reach = gap + thing.half_long * 2 + vehicle.long + 14
		if (aside > -PASSING_MOST && aside < -0.2 && path.long - vehicle.along > reach && may_pass(traffic, vehicle, aside, reach, ASIDE_SLOPE, false)) {
			vehicle.aside_wanted = aside
			vehicle.slope = ASIDE_SLOPE
			vehicle.overtakes = undefined
			vehicle.passing = vehicle.along + gap + thing.half_long * 2 + vehicle.long + 1.5
			vehicle.signal = -1
		} else {
			// looked at again after a moment
			vehicle.behind_player -= 1.5
		}
	} else {
		// nothing to go round
	}
}

// where one rides who rides at the edge: as far right in the lane as there is road, here and a little further on
function keep_to_edge(traffic, vehicle) {
	let home = 0
	for (const wanted of HOMES) {
		let free = home === 0
		for (const far of free ? RIDER_LOOKS : []) {
			ahead_at(traffic, vehicle, far, here)
			ahead_at(traffic, vehicle, far + 1, front)
			// the street's own way there: it may turn
			const long = Math.max(0.01, Math.hypot(front.x - here.x, front.z - here.z))
			const right_x = -(front.z - here.z) / long * (wanted + RIDER_NEEDS)
			const right_z = (front.x - here.x) / long * (wanted + RIDER_NEEDS)
			free = free && kind_at(traffic.road, here.x + right_x, here.z + right_z, here.y) === ROAD
		}
		home = free ? wanted : home
	}
	vehicle.home = home
	vehicle.slope = vehicle.passing > 0 ? ASIDE_SLOPE : HOME_SLOPE
	vehicle.aside_wanted = vehicle.passing > 0 ? vehicle.aside_wanted : home
}

// whether there is time to overtake: nobody comes on the way it takes, and no one of the same lane stands or drives close before him
function has_time(traffic, vehicle, thing, ahead, aside) {
	const { paths } = traffic.ways
	const faster = Math.max(1.5, Math.min(vehicle.fastest, paths[vehicle.path].limit * vehicle.pace, thing.speed + RIDER_PASSED_BY) - thing.speed)
	const far = ahead + vehicle.long + RIDER_BEFORE
	const reach = Math.min(RIDER_SEEN, far * (1 + thing.speed / faster))
	const front_free = traffic.on[vehicle.path].every((spot) => spot.vehicle === vehicle || spot.front < vehicle.along || spot.rear > vehicle.along + far)
	return front_free && may_pass(traffic, vehicle, aside, reach, RIDER_SLOPE, true)
}

// one who rides at the edge before the vehicle is overtaken with room beside him where nobody comes: until then it keeps behind him
function overtake(traffic, vehicle) {
	const rider = vehicle.overtakes
	if (rider !== undefined) {
		const ahead = (rider.x - vehicle.x) * vehicle.way_x + (rider.z - vehicle.z) * vehicle.way_z
		const across = (rider.z - vehicle.z) * vehicle.way_x - (rider.x - vehicle.x) * vehicle.way_z
		if (rider.gone || ahead < -(vehicle.long + rider.long) / 2 - 1.5 || ahead > 60 || Math.abs(across) > 6) {
			vehicle.overtakes = undefined
			vehicle.aside_wanted = 0
		} else if (ahead > (vehicle.long + rider.long) / 2 + 1 && !has_time(traffic, vehicle, thing_of(rider), ahead, vehicle.aside_wanted)) {
			// somebody comes: back behind him
			vehicle.overtakes = undefined
			vehicle.aside_wanted = 0
		} else {
			// still beside him, or behind
		}
	} else {
		const reach = vehicle.long / 2 + 10 + vehicle.speed * RIDER_SECONDS
		for (const thing of traffic.things) {
			if (thing.vehicle?.kind.rides !== undefined && vehicle.overtakes === undefined) {
				const ahead = (thing.x - vehicle.x) * vehicle.way_x + (thing.z - vehicle.z) * vehicle.way_z
				const across = (thing.z - vehicle.z) * vehicle.way_x - (thing.x - vehicle.x) * vehicle.way_z
				const same_way = thing.way_x * vehicle.way_x + thing.way_z * vehicle.way_z > 0.9
				const aside = across - thing.half_wide - RIDER_ROOM - vehicle.half_wide
				const near = ahead > 0 && ahead < reach && across > 0 && across < 3 && same_way && !(Math.abs(thing.y - vehicle.y) > STOREY)
				if (near && aside < 0 && aside > -RIDER_ASIDE && vehicle.speed > RIDER_ROLLS && thing.speed > RIDER_ROLLS && has_time(traffic, vehicle, thing, ahead, aside)) {
					vehicle.overtakes = thing.vehicle
					vehicle.aside_wanted = aside
					vehicle.slope = RIDER_SLOPE
				} else {
					// far away, no way past him now, or room enough beside him
				}
			} else {
				// no one at the edge
			}
		}
	}
}

// how far the vehicle may go through the player's standing car: more the longer it waits beside it, nothing once it has got away
function push_by(traffic, vehicle, thing) {
	const beside = Math.abs(thing.speed) < 0.3 && Math.hypot(vehicle.x - thing.x, vehicle.z - thing.z) < vehicle.long / 2 + thing.half_long + 2
	if (beside && vehicle.speed < 0.3 && (vehicle.waited > PUSHES_AFTER || vehicle.pushes > 0)) {
		vehicle.pushes = Math.min(PUSHES_MOST, vehicle.pushes + PUSHES * traffic.decided)
	} else {
		vehicle.pushes = beside ? vehicle.pushes : 0
	}
}

// two trams that meet on the two tracks of a street: the rails lie so that they pass, with less room between them than cars keep
function is_passing_tram(vehicle, thing) {
	return vehicle.kind === TRAM && thing.vehicle?.kind === TRAM && vehicle.way_x * thing.way_x + vehicle.way_z * thing.way_z < 0
}

export function decide(traffic, vehicle, numbers) {
	const { paths } = traffic.ways
	const path = paths[vehicle.path]
	vehicle.brisk = traffic.time - vehicle.before_player < 1 ? BRISK : 1
	take_another_way(traffic, vehicle)
	choose_way(traffic, vehicle)
	check_held(traffic, vehicle)
	let pull = look_ahead(traffic, vehicle, path)
	if (path.stops.length > 0 && vehicle.kind.stops === true) {
		pull = Math.min(pull, halt_pull(traffic, vehicle, path))
	} else {
		// nobody waits for it
	}
	pull = path.kind === TRACK ? Math.min(pull, track_pull(traffic, vehicle)) : pull
	const reach = 8 + vehicle.speed * 1.2 + vehicle.speed * vehicle.speed / (2 * 1.5)
	// who comes up behind the car that has not yet driven off stops at a line well back of it
	const back = metres_to_line(traffic, vehicle, reach)
	if (back < reach) {
		pull = Math.min(pull, pull_for(vehicle, path.limit, back, 0, 0.7))
	} else {
		// far from it, not on its way there, or too near already to wait back
	}
	if (vehicle.kind.rides !== undefined) {
		keep_to_edge(traffic, vehicle)
	} else if (vehicle.passing === 0 && path.kind !== TRACK) {
		overtake(traffic, vehicle)
	} else {
		// on rails, or on its way round the player's car
	}
	for (const thing of traffic.things) {
		if (thing.vehicle !== vehicle && !is_passing_tram(vehicle, thing)) {
			const gap = free_before(traffic, vehicle, thing, reach, room_beside(vehicle, thing))
			if (gap < reach) {
				const least = thing.vehicle === undefined && thing.speed < 0.5 ? BEHIND_PLAYER : vehicle.least + 0.6
				pull = Math.min(pull, pull_for(vehicle, path.limit, gap, speed_along(vehicle, thing), least))
			} else {
				// not in its way
			}
			if (thing.vehicle === undefined) {
				pass_player(traffic, vehicle, thing, gap, numbers)
				push_by(traffic, vehicle, thing)
			} else {
				// only the player is gone round
			}
		} else {
			// itself, or a tram on the other track
		}
	}
	if (vehicle.passing > 0) {
		pull = Math.min(pull, pull_for(vehicle, PASSING_SPEED, 99, 0, 0))
		vehicle.signal = vehicle.signal === 0 ? -1 : vehicle.signal
		if (vehicle.along > vehicle.passing) {
			vehicle.aside_wanted = vehicle.home
			vehicle.passing = 0
		} else {
			// still beside it
		}
	} else if (vehicle.overtakes !== undefined) {
		pull = Math.min(pull, pull_for(vehicle, vehicle.overtakes.speed + RIDER_PASSED_BY, 99, 0, 0))
	} else {
		// in its lane
	}
	pull = path.kind === TRACK ? Math.min(pull, meets_cars(traffic, vehicle, path)) : pull
	vehicle.pull = vehicle.halt > 0 || vehicle.stunned > 0 ? HARDEST : pull
	vehicle.braking = vehicle.pull < -0.35 || vehicle.speed < 0.4 && vehicle.pull < 0.2
}

// a tram watches every vehicle near its rails: a lane may run on them
function meets_cars(traffic, tram, path) {
	let pull = tram.eager
	const reach = 8 + tram.speed * 1.2 + tram.speed * tram.speed / (2 * 1.3)
	for (const other of traffic.vehicles) {
		if (other.path !== tram.path && Math.abs(other.x - tram.x) + Math.abs(other.z - tram.z) < reach + 40 && !is_passing_tram(tram, thing_of(other))) {
			const thing = thing_of(other)
			// who waits for it at his line is passed closely: else each would wait for the other
			const gap = free_before(traffic, tram, thing, reach, other.speed < 0.3 && other.waits_for === "tram" ? CLOSELY : room_beside(tram, thing))
			pull = gap < reach ? Math.min(pull, pull_for(tram, path.limit, gap, speed_along(tram, thing), 2)) : pull
		} else {
			// far from the rails, or a tram on the other track
		}
	}
	return pull
}

export function thing_of(vehicle) {
	return { x: vehicle.x, y: vehicle.y, z: vehicle.z, way_x: vehicle.way_x, way_z: vehicle.way_z, half_long: vehicle.long / 2, half_wide: vehicle.half_wide, speed: vehicle.speed, vehicle }
}

// a place on the vehicle's way so many metres behind its front
function behind_at(paths, vehicle, far, out) {
	let number = vehicle.path
	let along = vehicle.along - far
	let index = 0
	while (along < 0 && index < vehicle.trail.length) {
		number = vehicle.trail[index]
		along += paths[number].long
		index += 1
	}
	point_on(paths[number], along, out)
}

// where the vehicle's body is: its axles on its way, the body between them
export function stand_on_way(traffic, vehicle, with_heights) {
	const { kind, long } = vehicle
	const { paths } = traffic.ways
	behind_at(paths, vehicle, kind.front, front)
	behind_at(paths, vehicle, long - kind.back, back)
	let far = Math.max(0.1, Math.hypot(front.x - back.x, front.z - back.z))
	let way_x = (front.x - back.x) / far
	let way_z = (front.z - back.z) / far
	if (vehicle.aside !== 0 || vehicle.aside_back !== 0) {
		front.x -= way_z * vehicle.aside
		front.z += way_x * vehicle.aside
		back.x -= way_z * vehicle.aside_back
		back.z += way_x * vehicle.aside_back
		far = Math.max(0.1, Math.hypot(front.x - back.x, front.z - back.z))
		way_x = (front.x - back.x) / far
		way_z = (front.z - back.z) / far
	} else {
		// in the middle of its lane
	}
	vehicle.way_x = way_x
	vehicle.way_z = way_z
	vehicle.x = front.x - way_x * (long / 2 - kind.front)
	vehicle.z = front.z - way_z * (long / 2 - kind.front)
	if (with_heights) {
		const high = ground_at(traffic.road, front.x, front.z, front.y)
		const low = ground_at(traffic.road, back.x, back.z, back.y)
		const rise = (high - low) / far
		vehicle.nose = Math.atan(rise) * 180 / Math.PI
		vehicle.y = high - rise * (long / 2 - kind.front)
	} else {
		// asked for when it is drawn
	}
}

export function touches(vehicle, thing, gives) {
	const half_wide = vehicle.half_wide - (gives ?? 0)
	const from_x = thing.x - vehicle.x
	const from_z = thing.z - vehicle.z
	const half_long = vehicle.long / 2
	let apart = false
	if (Math.abs(from_x) + Math.abs(from_z) < (half_long + thing.half_long + 3) * 1.5 && !(Math.abs(thing.y - vehicle.y) > STOREY)) {
		const turned = Math.abs(vehicle.way_x * thing.way_x + vehicle.way_z * thing.way_z)
		const across = Math.abs(vehicle.way_x * thing.way_z - vehicle.way_z * thing.way_x)
		apart = Math.abs(from_x * vehicle.way_x + from_z * vehicle.way_z) > half_long + thing.half_long * turned + thing.half_wide * across
			|| Math.abs(from_z * vehicle.way_x - from_x * vehicle.way_z) > half_wide + thing.half_long * across + thing.half_wide * turned
			|| Math.abs(from_x * thing.way_x + from_z * thing.way_z) > thing.half_long + half_long * turned + half_wide * across
			|| Math.abs(from_z * thing.way_x - from_x * thing.way_z) > thing.half_wide + half_long * across + half_wide * turned
	} else {
		apart = true
	}
	return !apart
}

export function move(traffic, vehicle, delta) {
	const { paths } = traffic.ways
	const speed = Math.max(0, vehicle.speed + vehicle.pull * delta)
	const far = (speed + vehicle.speed) / 2 * delta
	const { path, along, aside, aside_back } = vehicle
	vehicle.speed = speed
	vehicle.along += far
	vehicle.halt = Math.max(0, vehicle.halt - delta)
	vehicle.stunned = Math.max(0, vehicle.stunned - delta)
	vehicle.travelled += far
	vehicle.shown += Math.max(-delta * 2.5, Math.min(delta * 2.5, (speed > 0.6 ? 1 : 0) - vehicle.shown))
	vehicle.waited = speed < 0.3 ? vehicle.waited + delta : 0
	vehicle.aside += Math.max(-far * vehicle.slope, Math.min(far * vehicle.slope, vehicle.aside_wanted - vehicle.aside))
	vehicle.aside_back += (vehicle.aside - vehicle.aside_back) * Math.min(1, far / (vehicle.long * 0.45))
	vehicle.aside_back = vehicle.aside === 0 && Math.abs(vehicle.aside_back) < 0.01 ? 0 : vehicle.aside_back
	if (vehicle.along >= paths[path].long && vehicle.route.length > 0) {
		vehicle.along -= paths[path].long
		vehicle.path = vehicle.route.shift()
		vehicle.trail = [path, ...vehicle.trail.slice(0, 5)]
	} else if (vehicle.along > paths[path].long) {
		vehicle.along = paths[path].long
		vehicle.speed = 0
		vehicle.leaves = true
	} else {
		// on the same path
	}
	const { x: from_x, z: from_z } = vehicle
	stand_on_way(traffic, vehicle, true)
	const { player } = traffic
	// one the player ran into from behind drives off as soon as its way is free
	const comes_nearer = Math.hypot(vehicle.x - player.x, vehicle.z - player.z) < Math.hypot(from_x - player.x, from_z - player.z)
	if (far > 0 && comes_nearer && player.thing !== undefined && touches(vehicle, { ...player.thing, half_wide: BRUSHES }, OTHERS_GIVE + vehicle.pushes)) {
		// never into the player's car: it stands where it stood
		if (vehicle.path !== path) {
			vehicle.route = [vehicle.path, ...vehicle.route]
			vehicle.path = path
			vehicle.trail = vehicle.trail.slice(1)
		} else {
			// on the same path
		}
		vehicle.along = along
		vehicle.travelled -= far
		vehicle.aside = aside
		vehicle.aside_back = aside_back
		vehicle.stunned = vehicle.speed > 1 ? 1.5 : vehicle.stunned
		vehicle.speed = 0
		vehicle.held += delta
		stand_on_way(traffic, vehicle, true)
	} else {
		// free; one that stands and does not try has not got free
		vehicle.held = far > 0 ? 0 : vehicle.held
	}
}
