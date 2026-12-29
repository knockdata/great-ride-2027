// game/traffic/traffic_hurry.js — the city makes way for the player (1223-6): nobody who drives here stands long at a red light, or
// behind someone who waits.
//
//   make_way(traffic, player, delta)      once a step. A light ahead of the player cuts the other street's green short, so that his
//                                         comes within seconds (10 at most, 1223-6), and keeps his until he is through; standing, it is the light he looks at; who drives in front of him is
//                                         noted (vehicle.before_player: the time it was last so) and waits for less
//                                         (traffic_crossings.js). The ways the player is about to take through the crossing before
//                                         him are noted too (traffic.player_ways): who would wait there for another waits for him
//
// A controller's clock is moved for that, never a lamp by itself: yellow and all red last as long as ever.
import { STOREY } from "game/road/road.js"
import { LANE, THROUGH, TRACK } from "game/road/traffic_ways.js"
import { green_of, light_of, GREEN } from "game/traffic/traffic_lights.js"

// a post for walkers alone, among the kinds of posts (traffic_lights.js HEADS)
const WALKERS_POST = 3
// seconds between two looks at where the player drives
const LOOKS_EVERY = 0.25
// how far ahead a light is asked, metres, and how near one has to be to be kept green
const ASKED = 120
const KEPT = 70
// metres from a lane's middle that still count as on it
const BESIDE = 5
// the other street's green lasts at least this long, and the player's own is kept at most this much longer, seconds
const OTHERS_LEAST = 4
const KEPT_MOST = 25
// the light a player who stands looks at: within so many metres ahead and to either side, its head turned to him by at least this
// (the cosine), and he slower than this, metres a second
const SEEN_AHEAD = 60
const SEEN_ASIDE = 16
const TURNED_TO = 0.75
const STANDS = 1.5
// the player comes to a crossing: this near its line, metres, and before that as far as so much braking takes, metres a second
// squared; and no slower than this, metres a second
const AT_THE_LINE = 8
const BRAKES = 2.5
const COMES = 1

// the lane, or the way through a crossing, the player's car drives on: { path, along }, or undefined
function lane_of(paths, player) {
	const x = player.place[0]
	const z = player.place[2]
	const way = player.heading * Math.PI / 180
	let best = undefined
	let nearest = BESIDE
	for (const path of paths) {
		if (path.kind !== TRACK && x > path.low[0] - BESIDE && x < path.high[0] + BESIDE && z > path.low[1] - BESIDE && z < path.high[1] + BESIDE) {
			for (let index = 1; index < path.x.length; index += 1) {
				const step_x = path.x[index] - path.x[index - 1]
				const step_z = path.z[index] - path.z[index - 1]
				const away = Math.hypot(path.x[index] - x, path.z[index] - z)
				if (away < nearest && (step_x * Math.sin(way) - step_z * Math.cos(way)) > 0.6 * Math.hypot(step_x, step_z) && !(Math.abs(path.y?.[index] - player.place[1]) > STOREY)) {
					nearest = away
					best = { path, along: index * path.step }
				} else {
					// further off, driven the other way, or on another storey
				}
			}
		} else {
			// another street
		}
	}
	return best
}

// the way most go on from a path: straight on, the larger street first
function way_on(paths, path) {
	let best = undefined
	let most = -1
	for (const number of path.next) {
		const worth = (paths[number].turn === 0 ? 1000 : 0) + paths[number].rank * 100 + Math.min(99, paths[number].reach / 10)
		if (worth > most) {
			most = worth
			best = paths[number]
		} else {
			// a smaller one
		}
	}
	return best
}

// the ways through a crossing the player is on, or comes to as the next one, with a green light if there is one: where he signals to,
// or any of them where that says nothing
function ways_of_player(traffic, player, found) {
	const { paths, controllers } = traffic.ways
	let ways = []
	if (found !== undefined && player.speed > COMES) {
		const { path, along } = found
		if (path.kind === LANE) {
			const near = path.long - along < AT_THE_LINE + player.speed * player.speed / (2 * BRAKES)
			const green = path.controller < 0 || light_of(controllers[path.controller], path.phase, traffic.time) === GREEN
			const signalled = path.next.filter((number) => Math.sign(paths[number].turn) === player.signal)
			ways = near && green && traffic.on[path.number].every((spot) => spot.front < along) ? signalled.length > 0 ? signalled : path.next : []
		} else {
			ways = [path.number]
		}
	} else {
		// he stands, or drives where the others do not
	}
	return ways
}

// what lies ahead of the player: the lights he comes to, and who drives before him
function look_ahead(traffic, player) {
	const { paths } = traffic.ways
	const found = lane_of(paths, player)
	traffic.player_ways = ways_of_player(traffic, player, found)
	traffic.player_on = found !== undefined && found.path.kind === THROUGH && player.speed > COMES ? { path: found.path.number, along: found.along } : undefined
	const lights = []
	traffic.ahead = []
	let path = found === undefined ? undefined : found.path
	let start = found === undefined ? 0 : -found.along
	while (path !== undefined && start < ASKED) {
		traffic.ahead.push(path.number)
		for (const spot of traffic.on[path.number]) {
			if (start + spot.front > 0) {
				spot.vehicle.before_player = traffic.time
			} else {
				// behind him
			}
		}
		start += path.long
		// a controller has several crossings: only what he comes to first is asked of it
		if (path.controller >= 0 && start > -2 && !lights.some((light) => light.controller === path.controller)) {
			lights.push({ controller: path.controller, phase: path.phase, away: start })
		} else {
			// nothing holds him there
		}
		path = way_on(paths, path)
	}
	return lights
}

// the light the player looks at as he stands: the nearest post ahead of him whose front, or whose head on the back (a crossing's far
// side), is turned to him. What he sees counts, whichever lane he is taken to stand in: { controller, phase, away }, or undefined
function light_seen(traffic, player) {
	const way_x = Math.sin(player.heading * Math.PI / 180)
	const way_z = -Math.cos(player.heading * Math.PI / 180)
	let seen = undefined
	for (const [kind, x, y, z, turn, controller, phase] of traffic.ways.posts) {
		const across = x - player.place[0]
		const deep = z - player.place[2]
		const away = across * way_x + deep * way_z
		const aside = Math.abs(deep * way_x - across * way_z)
		const turned = Math.abs(Math.sin(turn) * way_x + Math.cos(turn) * way_z)
		if (kind < WALKERS_POST && controller >= 0 && away > 0 && away < SEEN_AHEAD && aside < SEEN_ASIDE && turned > TURNED_TO && Math.abs(y - player.place[1]) < STOREY && (seen === undefined || away < seen.away)) {
			seen = { controller, phase, away }
		} else {
			// for walkers, behind him, to the side, turned to another street, or further off
		}
	}
	return seen
}

export function make_way(traffic, player, delta) {
	const drives = player.engine === "running" && player.gear !== "P"
	if (traffic.time - traffic.looked_ahead > LOOKS_EVERY) {
		traffic.looked_ahead = traffic.time
		traffic.player_ways = []
		traffic.player_on = undefined
		const on_his_way = look_ahead(traffic, player)
		const seen = Math.abs(player.speed) < STANDS ? light_seen(traffic, player) : undefined
		const lights = seen !== undefined ? [seen, ...on_his_way.filter((light) => light.controller !== seen.controller)] : on_his_way
		// a car that stands with its engine off asks for no green
		traffic.lights_ahead = drives ? lights : []
	} else {
		// as it was a moment ago
	}
	for (const { controller: number, phase, away } of traffic.lights_ahead) {
		const controller = traffic.ways.controllers[number]
		const mine = green_of(controller, phase, traffic.time)
		const others = green_of(controller, 1 - phase, traffic.time)
		if (mine !== undefined && mine.left < 2 && away < KEPT && (traffic.kept[number] ?? 0) < KEPT_MOST) {
			// the clock stands still
			controller[4] -= delta
			traffic.kept[number] = (traffic.kept[number] ?? 0) + delta
		} else if (others !== undefined && others.since > OTHERS_LEAST) {
			// the clock jumps to where the others' green ends
			controller[4] += others.left
			traffic.kept[number] = 0
		} else {
			// it is green for long enough, or about to change by itself
		}
	}
}
