// game/traffic/traffic.js — the other traffic, moving (1223-6): cars, buses, lorries and trams on the lanes round the player, and the
// traffic lights; and with them the people who walk on the pavements (walkers.js). No drawing.
//
//   traffic_start(road, seed, country, trams, buses) the traffic of one drive, the same for the same seed; road: road.js; country:
//                                                    whose vehicles (traffic_kinds.js); trams: the two colours of the city's trams,
//                                                    left out Stockholm's; buses: the two of its buses, likewise. Nobody is there before the first step, which fills the
//                                                    streets round the player, a way behind his car left free until he first drives off
//   traffic_step(traffic, player, delta, numbers)    the same traffic, delta seconds later; player: the state of drive.js
//   movers_of(traffic, since)                        what is to be drawn since seconds after the last step, as game/city/city.js takes
//                                                    it (seen.movers, seen.lamps): { movers: [{ part, place, heading, nose, colours,
//                                                    lamps: { brake, signal (-1, 0, 1: lit now), front }, number }], lamps: those of the
//                                                    traffic lights }
//   street_drawn(traffic, { walkers, all_walkers, riders })    which of the people's models the city has: who has none is not there
//   boxes_of(traffic)                                the vehicles near the player as solid boxes, for drive_step: [{ x, y, z, way_x,
//                                                    way_z, half_long, half_wide, speed }]
//
// How it works: the lanes come cut at their stop lines, with a way for each turn through a crossing (traffic_ways.js, read from
// road.bin). A vehicle is a place along such a path and a speed; it follows the middle of it with both axles. Ahead of it are the one
// before, the line it may not cross yet (traffic_crossings.js gives the ways out, one at a time where they meet), the bends and the
// player's car (traffic_drivers.js). Vehicles come and go where the player cannot see it (traffic_vehicles.js). The lights and who
// stands before the player hurry for him (traffic_hurry.js).
import { ways_of } from "game/road/traffic_ways.js"
import { note_places, note_vehicle, decide, move, stand_on_way, thing_of, touches } from "game/traffic/traffic_drivers.js"
import { people_street, keep_behind, take_out } from "game/traffic/traffic_vehicles.js"
import { kinds_of, riders_of, TRAM, TRAM_COLOURS } from "game/road/traffic_kinds.js"
import { lamps_of } from "game/traffic/traffic_lights.js"
import { make_way } from "game/traffic/traffic_hurry.js"
import { walkers_start, walkers_step, walkers_seen, walkers_drawn } from "game/traffic/walkers.js"

// each driver looks up this often: every so many steps, not all at the same one
const EVERY = 3
// the player's car, metres (drive.js has the same outline)
const HALF_LONG = 2.25
const HALF_WIDE = 0.92
// a ride that cannot stop for others (the city viewer's, player.clears) has whoever comes this near taken out of its way, metres (1227-6)
const CLEARS = 1
// moved this far between two steps the player has begun somewhere else
const JUMP = 60
// vehicles this near may be run into
const NEAR_PLAYER = 30
const LIGHTS_REACH = 220
// a bicycle's five turns of a wheel, metres (city_shader.js rider_corner)
const WHEELS_ROUND = 10.68
const BLINK_SECONDS = 0.68
// a knock slower than this (metres a second) stops nobody
const SOFT = 1.5

export function traffic_start(road, seed, country, trams, buses) {
	const ways = ways_of(road)
	return {
		road, ways, kinds: kinds_of(country, buses), riders: riders_of(country), trams: trams ?? TRAM_COLOURS, seed: Math.floor((seed ?? 1) * 7919) | 0, time: 0, tick: 0, vehicles: [], made: 0,
		// per path: who stands on it, who holds it, metres of it that are promised; turns: how many holds were given
		on: ways === undefined ? [] : ways.paths.map(() => []), touched: [], holding: ways === undefined ? [] : ways.paths.map(() => []), turns: 0, promised: ways === undefined ? [] : ways.paths.map(() => 0),
		// when someone who waited long last asked for each way
		urgent: [], urgent_into: [],
		// the lights ahead of the player, when they were last looked for, and how long each was kept green for him
		lights_ahead: [], looked_ahead: -9, kept: [], player_ways: [], player_on: undefined, ahead: [],
		// who rides at the edge: whether the city has their models, the lanes near by for them, and which lanes lie at an edge
		riders_drawn: true, near_edge: [], edge_weights: [], edge_sum: 0, riders_wanted: 0, edges: [],
		near: [], weights: [], sum: 0, wanted: 0, looked: undefined, fresh: true, decided: 0,
		player: { x: 0, z: 0, thing: undefined, lamps: false }, things: [],
		// the way left free behind the player's car at the start (traffic_vehicles.js keep_behind)
		behind: { metres: 0, held: false },
		// the people on the pavements: a chance of their own, so the vehicles are the same with and without them
		walkers: walkers_start(road, seed),
	}
}

function empty_street(traffic) {
	traffic.vehicles = []
	traffic.on = traffic.on.map(() => [])
	traffic.touched = []
	traffic.holding = traffic.holding.map(() => [])
	traffic.promised = traffic.promised.map(() => 0)
	traffic.looked = undefined
	traffic.fresh = true
}

// which models the city has: of those who walk (walkers.js), and of those who ride at the street's edge
export function street_drawn(traffic, { walkers, all_walkers, riders }) {
	walkers_drawn(traffic.walkers, walkers, all_walkers)
	if (traffic.riders_drawn !== riders) {
		traffic.riders_drawn = riders
		traffic.looked = undefined
	} else {
		// as it was
	}
}

// what the lanes alone do not tell the others of: the player's car, the trams, who goes round the player, and who drives where two
// paths lie over each other
function note_things(traffic, player) {
	const way = player.heading * Math.PI / 180
	const thing = { x: player.place[0], y: player.place[1], z: player.place[2], way_x: Math.sin(way), way_z: -Math.cos(way), half_long: HALF_LONG, half_wide: HALF_WIDE, speed: player.speed, vehicle: undefined }
	traffic.player = { x: thing.x, z: thing.z, thing, lamps: false }
	traffic.things = [thing]
	for (const vehicle of traffic.vehicles) {
		if (vehicle.kind === TRAM || vehicle.kind.rides !== undefined || traffic.ways.paths[vehicle.path].lies || vehicle.aside !== 0 || vehicle.aside_wanted !== 0) {
			traffic.things.push(thing_of(vehicle))
		} else {
			// its lane says where it is
		}
	}
}

function clear_way(traffic, player) {
	if (player.clears === true) {
		const wider = { ...traffic.player.thing, half_long: HALF_LONG + CLEARS }
		take_out(traffic, (vehicle) => touches(vehicle, wider))
	} else {
		// it drives round them, or stops
	}
}

// the one the player ran into stands still for a while, its driver looks round; a soft touch is let pass
function stop_who_was_hit(traffic, player) {
	if (player.time - player.bumped_at < 0.3 && player.bump > SOFT) {
		const { thing } = traffic.player
		const wider = { ...thing, half_long: thing.half_long + 0.5, half_wide: thing.half_wide + 0.4 }
		for (const vehicle of traffic.vehicles) {
			if (touches(vehicle, wider)) {
				vehicle.stunned = Math.min(4, player.bump * 0.6)
				vehicle.speed = 0
			} else {
				// another was hit
			}
		}
	} else {
		// nothing happened
	}
}

export function traffic_step(traffic, player, delta, numbers) {
	traffic.time += delta
	traffic.tick += 1
	if (traffic.ways !== undefined) {
		if (Math.hypot(player.place[0] - traffic.player.x, player.place[2] - traffic.player.z) > JUMP) {
			empty_street(traffic)
		} else {
			// it drove on
		}
		note_things(traffic, player)
		note_places(traffic)
		clear_way(traffic, player)
		make_way(traffic, player, delta)
		keep_behind(traffic, player)
		people_street(traffic, numbers, function stand(vehicle) {
			stand_on_way(traffic, vehicle, true)
			// not into the player's car, wherever that stands
			if (!touches(vehicle, { ...traffic.player.thing, half_long: HALF_LONG + 4, half_wide: HALF_WIDE + 1 })) {
				traffic.vehicles.push(vehicle)
				if (vehicle.kind.rides === undefined) {
					note_vehicle(traffic, vehicle, traffic.on, traffic.ways.paths)
				} else {
					// beside the others, not one behind the other with them
				}
			} else {
				// another is tried
			}
		})
		note_places(traffic)
		stop_who_was_hit(traffic, player)
		traffic.decided = delta * EVERY
		for (const vehicle of traffic.vehicles) {
			if ((traffic.tick + vehicle.number) % EVERY === 0) {
				decide(traffic, vehicle, numbers)
			} else {
				// it goes on as it did
			}
		}
		for (const vehicle of traffic.vehicles) {
			move(traffic, vehicle, delta)
		}
	} else {
		// a road without lanes to follow
	}
	walkers_step(traffic.walkers, player, delta, numbers.people_most)
	return traffic
}

export function movers_of(traffic, since) {
	const { player } = traffic
	const front = player.lamps
	const movers = traffic.vehicles.map(function mover_of(vehicle) {
		const blinks = (traffic.time + vehicle.number * 0.13) % BLINK_SECONDS < BLINK_SECONDS / 2
		const far = vehicle.speed * (since ?? 0)
		return {
			part: vehicle.kind.part, number: vehicle.number, place: [vehicle.x + vehicle.way_x * far, vehicle.y + Math.tan(vehicle.nose * Math.PI / 180) * far, vehicle.z + vehicle.way_z * far], heading: Math.atan2(vehicle.way_x, -vehicle.way_z) * 180 / Math.PI, nose: vehicle.nose,
			colours: vehicle.colours, lamps: { brake: vehicle.braking, signal: blinks ? vehicle.signal : 0, front },
			walk: vehicle.kind.pedals === true ? { phase: (vehicle.travelled + far) / WHEELS_ROUND, shown: vehicle.shown, size: 1 } : undefined,
		}
	})
	return { movers: [...movers, ...walkers_seen(traffic.walkers, since)], lamps: traffic.ways === undefined ? [] : lamps_of(traffic.ways, traffic.time, player.x, player.z, LIGHTS_REACH) }
}

export function boxes_of(traffic) {
	const { player } = traffic
	return traffic.vehicles.filter((vehicle) => Math.abs(vehicle.x - player.x) < NEAR_PLAYER && Math.abs(vehicle.z - player.z) < NEAR_PLAYER).map(thing_of)
}
