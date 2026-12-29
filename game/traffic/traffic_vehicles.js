// game/traffic/traffic_vehicles.js — the vehicles on the street (1223-6): where they come into being and where they go away, only where
// the player does not see it, behind houses or beyond UNSEEN metres. Of which kinds they are: traffic_kinds.js.
//
//   people_street(traffic, numbers, stand) once a step: a few go, a few come, until as many are there as the streets near by hold;
//                                        stand(vehicle) puts a new one among the others
//   keep_behind(traffic, player)         once a step, before it: where the drive begins, a way behind the player's car is left
//                                        free, KEPT_BEHIND metres (KEPT_BEHIND_SLOW in a slow street), by those put there and by
//                                        those that come up (traffic.behind.held, until he first drives off)
//   metres_to_line(traffic, vehicle, reach) metres from a vehicle to the line it waits at before that space, 999 where there is none
//   is_edge(traffic, path)               whether a path is the lane at a slow street's edge, where bicycles ride
//   chance(traffic)                      the drive's next random number, 0 to 1
import { LANE, fastest_at, point_on } from "game/road/traffic_ways.js"
import { give_back_all } from "game/traffic/traffic_crossings.js"
import { TRAM } from "game/road/traffic_kinds.js"
import { kind_at, street_at, ROAD, SOLID, STOREY } from "game/road/road.js"

// how many metres of lane one vehicle has for itself, by the street's rank (city/drive_map_network.py RANKS). With a third more
// vehicles one stands behind the others for over 10 s at 16 of 100 stops instead of 9 (187 and 202 stops looked at in Stockholm)
const METRES_EACH = [560, 280, 120, 56, 43, 40, 45, 40]
// how many metres of lane one at the street's edge has, on a bicycle, a scooter or a moped; never on a street faster than this, metres
// a second; and how far right of the lane's middle there must be no more road, or it is not the lane at the edge
const METRES_A_RIDER = 200
const RIDERS_FASTEST = 14.5
const EDGE = 3
// from here on a vehicle may come and go in sight; and no one is kept further away than this
const UNSEEN = 220
const AWAY = 262
// who has stood at a street's end for so long, seconds, leaves the game though it is seen
const AT_THE_END = 6
// no more than this many are set down on the player's way before him, as far ahead as he asks the lights: without lights, and with some
const MOST_AHEAD = 2
const MOST_AT_LIGHTS = 3
const REACH = 258
// the streets near by are looked for again once the player has moved this far
const LOOK_AGAIN = 15
// tries to stand a new one a step, and at the start
const TRIES = 2
const TRIES_AT_START = 900
// this many metres of house between the eye and a place hide it
const HOUSE_STEPS = 5
const SEE_STEP = 2
// the way left free behind the player's car at the start, metres, and in a street of so many km an hour or less
const KEPT_BEHIND = 25
const KEPT_BEHIND_SLOW = 15
const SLOW_LIMIT = 30
// the space kept free is the car's lane: this many metres wider to each side than the car itself, for those that look its way
const KEPT_ASIDE = 1.1
const SAME_WAY = 0.7
// how far before it a driver's way is looked along, and how gently who is put there may have to brake
const LOOKED_ALONG = 95
const STOPS_AT = 1.5
// he has driven off once he has gone this far, metres
const DRIVEN_OFF = 1
// who has been in the space he should wait before for this many metres comes up as ever
const LATE_TO_WAIT = 3
// metres a vehicle moves aside in a metre of its way, when it goes round something that stands
export const ASIDE_SLOPE = 0.5
const place = { x: 0, z: 0 }
const before = { x: 0, z: 0 }
const after = { x: 0, z: 0 }

// mulberry32 (Tommy Ettinger, public domain): the same numbers for the same seed everywhere
export function chance(traffic) {
	traffic.seed = (traffic.seed + 0x6d2b79f5) | 0
	let stirred = Math.imul(traffic.seed ^ (traffic.seed >>> 15), 1 | traffic.seed)
	stirred = (stirred + Math.imul(stirred ^ (stirred >>> 7), 61 | stirred)) ^ stirred
	return ((stirred ^ (stirred >>> 14)) >>> 0) / 4294967296
}

// one of the choices by its share; share_of answers each one's
function chosen_by(traffic, choices, share_of) {
	const sum = choices.reduce((total, one) => total + share_of(one), 0)
	let left = chance(traffic) * sum
	let found = choices[0]
	let done = false
	for (const one of choices) {
		if (!done) {
			found = one
			left -= share_of(one)
			done = left <= 0
		} else {
			// chosen before
		}
	}
	return found
}

// a colour "#rrggbb" as three bytes, a little lighter or darker than its like
function painted(colour, shade) {
	return [1, 3, 5].map((from) => Math.min(255, Math.round(parseInt(colour.slice(from, from + 2), 16) * shade)))
}

export function away_from_player(traffic, x, z) {
	return Math.hypot(x - traffic.player.x, z - traffic.player.z)
}

// whether a place cannot be seen by the player: far away, or a house stands between
export function is_hidden(traffic, x, z) {
	const { player, road } = traffic
	const far = away_from_player(traffic, x, z)
	let hidden = far > UNSEEN
	if (!hidden && far > 25) {
		const steps = Math.floor(far / SEE_STEP)
		let solid = 0
		for (let step = 2; step < steps && !hidden; step += 1) {
			const share = step / steps
			solid = kind_at(road, player.x + (x - player.x) * share, player.z + (z - player.z) * share) === SOLID ? solid + 1 : 0
			hidden = solid >= HOUSE_STEPS
		}
	} else {
		// far enough, or right before the eye
	}
	return hidden
}

// whether a path runs along the street's right edge, on a street slow enough for a bicycle. Looked for once
export function is_edge(traffic, path) {
	if (traffic.edges[path.number] === undefined) {
		let edges = 0
		let looks = 0
		for (let along = Math.min(3, path.long / 2); along < path.long; along += 12) {
			point_on(path, along, place)
			point_on(path, Math.max(0, along - 0.5), before)
			point_on(path, along + 0.5, after)
			const long = Math.max(0.01, Math.hypot(after.x - before.x, after.z - before.z))
			looks += 1
			edges += kind_at(traffic.road, place.x - (after.z - before.z) / long * EDGE, place.z + (after.x - before.x) / long * EDGE, place.y) !== ROAD ? 1 : 0
		}
		traffic.edges[path.number] = path.limit < RIDERS_FASTEST && edges * 2 > looks
	} else {
		// looked for before
	}
	return traffic.edges[path.number]
}

function box_away(path, x, z) {
	return Math.hypot(Math.max(path.low[0] - x, 0, x - path.high[0]), Math.max(path.low[1] - z, 0, z - path.high[1]))
}

// the lanes round the player and how many vehicles they hold
function look_round(traffic, numbers) {
	const { player, ways } = traffic
	if (traffic.looked === undefined || Math.hypot(player.x - traffic.looked.x, player.z - traffic.looked.z) > LOOK_AGAIN) {
		traffic.looked = { x: player.x, z: player.z }
		traffic.near = []
		traffic.weights = []
		traffic.near_edge = []
		traffic.edge_weights = []
		let wanted = 0
		for (const path of ways.paths) {
			if (path.kind === LANE && path.reach > 200 && box_away(path, player.x, player.z) < REACH) {
				let metres = 0
				for (let along = 5; along < path.long; along += 10) {
					point_on(path, along, place)
					metres += Math.hypot(place.x - player.x, place.z - player.z) < REACH ? 10 : 0
				}
				const share = metres / METRES_EACH[path.rank] * (0.25 + 0.75 * path.worth)
				if (metres > 0) {
					traffic.near.push(path)
					traffic.weights.push(share)
					wanted += share
					if (is_edge(traffic, path)) {
						traffic.near_edge.push(path)
						traffic.edge_weights.push(metres / METRES_A_RIDER * path.worth)
					} else {
						// too fast a street, or not the lane at its edge
					}
				} else {
					// only a corner of its box is near
				}
			} else {
				// too far away, or a way through a crossing
			}
		}
		traffic.sum = wanted
		traffic.edge_sum = traffic.edge_weights.reduce((sum, one) => sum + one, 0)
		traffic.riders_wanted = traffic.riders_drawn ? Math.min(numbers.riders_most ?? 14, Math.round(traffic.edge_sum * (numbers.traffic_share ?? 1))) : 0
		traffic.wanted = Math.min(numbers.traffic_most ?? 60, Math.round(wanted * (numbers.traffic_share ?? 1)))
	} else {
		// as it was
	}
}

// whether the path is free for so many metres either side of where a new vehicle would stand
function is_free(traffic, path, along, long) {
	let free = true
	for (const spot of traffic.on[path.number]) {
		free = free && (spot.rear > along + 9 || spot.front < along - long - 9)
	}
	// one that comes from the crossing behind it needs room to brake
	point_on(path, along - long / 2, place)
	for (const vehicle of traffic.vehicles) {
		free = free && Math.hypot(vehicle.x - place.x, vehicle.z - place.z) > (vehicle.long + long) / 2 + 3 + (along < 45 && vehicle.path !== path.number ? vehicle.speed * 3.5 : 0)
	}
	return free
}

export function make_vehicle(traffic, kind, path, along) {
	traffic.made += 1
	const pace = 0.86 + 0.2 * chance(traffic)
	// no two of one colour are quite alike
	const shade = 0.92 + 0.16 * chance(traffic)
	const four = kind.wears?.map((list) => painted(list[Math.floor(chance(traffic) * list.length)], shade))
	const [body, edge] = kind === TRAM ? traffic.trams.map((one) => painted(one, shade)) : four ?? [painted(chosen_by(traffic, kind.colours, (one) => one[1])[0], shade), [255, 255, 255]]
	const vehicle = {
		number: traffic.made, kind, long: kind.long, half_wide: kind.wide / 2, path: path.number, along, speed: 0, pull: 0, trail: [], route: [], holds: [],
		// how each driver is: how fast against the limit, seconds behind the one before, metres left when standing
		pace, headway: 1.1 + 0.6 * chance(traffic), least: 1.7 + 0.9 * chance(traffic), eager: kind.eager * (0.85 + 0.35 * chance(traffic)), gentle: kind.gentle, brisk: 1,
		waited: 0, held: 0, pushes: 0, last: -1, leaves: false, gone: false, behind_player: 0, before_player: -9, shuns: -1, turned_at: -9, halt: 0, halted: -1, stunned: 0, aside: 0, aside_back: 0, aside_wanted: 0, passing: 0,
		signal: 0, braking: false, waits: false, waits_for: "", x: 0, y: 0, z: 0, way_x: 0, way_z: -1, nose: 0, colours: four ?? [body, edge, [255, 255, 255], [255, 255, 255]],
		// who rides at the edge: how fast at most, and how far right of the lane's middle; whom this one is overtaking, and how steeply
		// it moves aside; the metres it has gone, and whether its feet are on the pedals, 0 to 1
		fastest: kind.rides === undefined ? 999 : kind.rides[0] + (kind.rides[1] - kind.rides[0]) * chance(traffic), home: 0, overtakes: undefined, slope: ASIDE_SLOPE, travelled: 0, shown: 1,
		spots: [0, 1, 2, 3].map(() => ({ vehicle: undefined, front: 0, rear: 0 })),
	}
	for (const spot of vehicle.spots) {
		spot.vehicle = vehicle
	}
	return vehicle
}

// whether a lane lies on the player's way and enough drive there before him already
function is_full(traffic, path) {
	const { paths } = traffic.ways
	const there = traffic.ahead.reduce((sum, number) => sum + traffic.on[number].length, 0)
	return traffic.ahead.includes(path.number) && there >= (traffic.ahead.some((number) => paths[number].controller >= 0) ? MOST_AT_LIGHTS : MOST_AHEAD)
}

export function keep_behind(traffic, player) {
	const { behind, road } = traffic
	if (traffic.fresh) {
		const street = street_at(road, player.place[0], player.place[2], player.heading, player.place[1])
		behind.metres = street !== undefined && street.limit <= SLOW_LIMIT ? KEPT_BEHIND_SLOW : KEPT_BEHIND
		behind.held = true
	} else {
		// found when the drive began
	}
	behind.held = behind.held && !(player.trip > DRIVEN_OFF)
}

// whether a path, so far along it, lies in the space right behind the player's car, going his way, at most so many metres back. Asked
// of the ground, not of lane numbers: several paths may lie over one another there
function is_kept(traffic, path, along, metres) {
	const { thing } = traffic.player
	point_on(path, along, place)
	point_on(path, along - 0.5, before)
	point_on(path, along + 0.5, after)
	const x = place.x - thing.x
	const z = place.z - thing.z
	const back = -(x * thing.way_x + z * thing.way_z) - thing.half_long
	const across = Math.abs(z * thing.way_x - x * thing.way_z)
	const step_x = after.x - before.x
	const step_z = after.z - before.z
	return back > -2 * thing.half_long && back < metres && across < thing.half_wide + KEPT_ASIDE
		&& step_x * thing.way_x + step_z * thing.way_z > SAME_WAY * Math.hypot(step_x, step_z) && !(Math.abs(place.y - thing.y) > STOREY)
}

// metres from a place on a path to where the way on from it comes into the space kept free, looked along for far metres; route: the
// paths it takes next, and past them every way on is looked along. 999 where none does
function metres_to_kept(traffic, path, along, route, far) {
	let metres = 999
	for (let step = 0; step < far && along + step <= path.long && metres === 999; step += 1) {
		metres = is_kept(traffic, path, along + step, traffic.behind.metres) ? step : 999
	}
	const left = path.long - along
	if (metres === 999 && left < far) {
		for (const number of route.length > 0 ? [route[0]] : path.next) {
			metres = Math.min(metres, left + metres_to_kept(traffic, traffic.ways.paths[number], 0, route.slice(1), far - left))
		}
	} else {
		// found, or looked far enough
	}
	return Math.min(999, metres)
}

// metres from the front of one that would stand so on a path to the space kept free: less than 0 where it would stand in it
function metres_clear(traffic, path, along, long) {
	const metres = metres_to_kept(traffic, path, Math.max(0, along - long), [], long + LOOKED_ALONG)
	return metres === 999 ? 999 : metres - long
}

// whether a vehicle was in the space kept free already LATE_TO_WAIT metres ago: it is too late to wait then
function is_late(traffic, vehicle) {
	const { paths } = traffic.ways
	const [last] = vehicle.trail
	let path = paths[vehicle.path]
	let along = vehicle.along - LATE_TO_WAIT
	if (along < 0 && last !== undefined) {
		path = paths[last]
		along += path.long
	} else {
		// on this path
	}
	return is_kept(traffic, path, Math.max(0, along), traffic.behind.metres)
}

// how far a vehicle is from the line it waits at, well back of the car that has not yet driven off: 999 where its way does not lead
// there, or it is already well inside
export function metres_to_line(traffic, vehicle, reach) {
	const path = traffic.ways.paths[vehicle.path]
	const { thing } = traffic.player
	const far = Math.min(reach, LOOKED_ALONG)
	const near = traffic.behind.held && Math.hypot(vehicle.x - thing.x, vehicle.z - thing.z) < far + traffic.behind.metres + 10
	return near && !is_late(traffic, vehicle) ? metres_to_kept(traffic, path, vehicle.along, vehicle.route, far) : 999
}

// tries to stand one more somewhere; anywhere: the drive begins, so everything may be seen to be there; rides: one of those at the edge
function add_one(traffic, anywhere, stand, rides) {
	const [near, weights, sum] = rides ? [traffic.near_edge, traffic.edge_weights, traffic.edge_sum] : [traffic.near, traffic.weights, traffic.sum]
	let left = chance(traffic) * sum
	let index = 0
	while (index < near.length - 1 && left > weights[index]) {
		left -= weights[index]
		index += 1
	}
	const path = near[index]
	const kinds = rides ? traffic.riders : path.rank >= 3 && path.wide && path.reach_wide > 400 ? traffic.kinds : traffic.kinds.filter((kind) => !kind.broad && (path.wide || kind.roomy !== true))
	const kind = chosen_by(traffic, kinds, (one) => one.share)
	const along = kind.long + 1 + chance(traffic) * (path.long - kind.long - 5)
	const metres = anywhere ? metres_clear(traffic, path, along, kind.long) : 999
	if (path.long > kind.long + 6 && metres >= 0 && !is_full(traffic, path) && is_free(traffic, path, along, kind.long)) {
		point_on(path, along - kind.long / 2, place)
		const far = away_from_player(traffic, place.x, place.z)
		if (far < REACH && (anywhere ? far > 14 : is_hidden(traffic, place.x, place.z))) {
			const vehicle = make_vehicle(traffic, kind, path, along)
			// who comes up behind the standing car can still stop for it gently
			vehicle.speed = Math.min(vehicle.fastest, path.long - along > 25 ? fastest_at(path, along) * 0.75 : 1, Math.sqrt(2 * STOPS_AT * metres))
			stand(vehicle)
		} else {
			// the player would see it come
		}
	} else {
		// no room there
	}
}

// a tram on each track near by: one for every 450 metres of it
function add_trams(traffic, anywhere, stand) {
	for (const { path } of traffic.ways.tracks) {
		if (box_away(path, traffic.player.x, traffic.player.z) < REACH) {
			const along = TRAM.long + 2 + chance(traffic) * (path.long - TRAM.long - 10)
			point_on(path, along - TRAM.long / 2, place)
			const far = away_from_player(traffic, place.x, place.z)
			// cars share its rails in some streets: it is not put on top of them
			const clear = traffic.vehicles.every((one) => Math.hypot(one.x - place.x, one.z - place.z) > (one.long + TRAM.long) / 2 + 3)
			const alone = clear && traffic.on[path.number].every((spot) => Math.abs(spot.front - along) > 450)
			// a long thing: both its ends have to be out of sight
			const clear_behind = !anywhere || metres_clear(traffic, path, along, TRAM.long) >= 0
			if (alone && clear_behind && far < REACH + 40 && (anywhere ? far > 40 : far > UNSEEN + 15) && kind_at(traffic.road, place.x, place.z) !== 0) {
				const tram = make_vehicle(traffic, TRAM, path, along)
				tram.speed = 5
				stand(tram)
			} else {
				// one is there, or it would be seen to come
			}
		} else {
			// no rails near
		}
	}
}

// the vehicles for which goes(vehicle) is true are there no more, and what they held is free
export function take_out(traffic, goes) {
	let gone = false
	for (const vehicle of traffic.vehicles) {
		if (goes(vehicle)) {
			give_back_all(traffic, vehicle)
			vehicle.gone = true
			gone = true
		} else {
			// it stays
		}
	}
	if (gone) {
		traffic.vehicles = traffic.vehicles.filter((vehicle) => vehicle.gone !== true)
	} else {
		// all stay
	}
}

function take_away(traffic) {
	take_out(traffic, function goes(vehicle) {
		const far = away_from_player(traffic, vehicle.x, vehicle.z)
		// each is looked at once a second
		const stuck = (vehicle.leaves || vehicle.waited > 100) && (traffic.tick + vehicle.number) % 60 === 0
		// at a street's end the player may stand behind it and see it all the time
		const may_go = () => vehicle.leaves && vehicle.waited > AT_THE_END || is_hidden(traffic, vehicle.x, vehicle.z)
		return far > AWAY + vehicle.long || stuck && may_go()
	})
}

function riders_there(traffic) {
	return traffic.vehicles.reduce((sum, vehicle) => sum + (vehicle.kind.rides === undefined ? 0 : 1), 0)
}

export function people_street(traffic, numbers, stand) {
	look_round(traffic, numbers)
	take_away(traffic)
	if (traffic.near.length > 0) {
		const tries = traffic.fresh ? TRIES_AT_START : TRIES
		for (let index = 0; index < tries && traffic.vehicles.length - riders_there(traffic) < traffic.wanted; index += 1) {
			add_one(traffic, traffic.fresh, stand, false)
		}
		for (let index = 0; index < tries && traffic.near_edge.length > 0 && riders_there(traffic) < traffic.riders_wanted; index += 1) {
			add_one(traffic, traffic.fresh, stand, true)
		}
	} else {
		// no street for cars near by
	}
	if (traffic.fresh || traffic.tick % 30 === 0) {
		for (let index = 0; index < (traffic.fresh ? 12 : 1); index += 1) {
			add_trams(traffic, traffic.fresh, stand)
		}
	} else {
		// asked twice a second
	}
	traffic.fresh = false
}
