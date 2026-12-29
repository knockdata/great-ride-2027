// game/road/traffic_ways.js — where the other traffic drives (1223-6): the lanes and the ways through the crossings of road.bin
// (written by tools/city/drive/drive_map_network.py), made ready to be followed.
//
//   ways_of(road)                 { paths, controllers, posts, tracks, zones (traffic_zones.js) }, or undefined when the road has none
//   point_on(path, along, out)    out.x, out.y, out.z: the place so many metres along a path (y undefined without heights)
//   fastest_at(path, along)       metres a second its bends allow there
//
// A path: { number, kind (LANE, THROUGH a crossing, TRACK of the tram), street, limit (metres a second), long (metres), x, z (its
// places, step metres apart), y (their heights, only in a city whose streets lie over each other), step, allowed (metres a second at each), mean (metres a second it is driven at on the average), next (the paths that go on at its end), from, to (a
// THROUGH's lanes), turn (-1, 0, 1), wide (a bus has room), rank (how large its street is: 0 to 7), meets (the ways that no one
// may be on at the same time), controller, phase (the light at its end, -1 none), stops (metres along it, where a bus or a tram
// halts), out (it leads out of all the ground there is: who comes to its end leaves the game), reach, reach_wide (how far one can go
// on from its start, at most FAR), worth (1, or TURNED_BACK where every way on turns back), low, high (its box), lies (its last
// metres are another path's too, and the map does not say that they meet) }.
import { TRAM } from "game/road/traffic_kinds.js"

export const LANE = 0
export const THROUGH = 1
export const TRACK = 2
const FAR = 900
// a way through a crossing that turns by more than this (degrees) goes back where it came from: few take it
const BACK = 140
const TURNED_BACK = 0.08
// what a driver lets the bends pull and how gently they are braked for, metres a second squared
const SIDEWAYS = 2.3
const BRAKED = 1.5
const SLOWEST = 2.2
// a gap this long between two paths is closed, centimetres
const GAP = 5
// a lane and a way through a crossing that end this near to each other, metres, lie over each other before it
const LIES = 1.5
// two trams pass where their tracks lie this far apart, metres, middle to middle; nearer than MEET they run into one track
const TRAMS_PASS = 2.85
const MEET = 1.9
// what a tram that halts leaves free before and behind a way across its track, metres
const LEFT_FREE = 1.5

// a path as the map has it: { row, highs }. A way through a crossing may end a little before the lane it leads into: that lane's first
// place is its last one, or who drives there would jump
function up_to_lane(network, number) {
	const row = network.paths[number]
	const highs = network.heights?.[number]
	const lane = row[1] === THROUGH ? network.paths[row[3]] : undefined
	const ends_before = lane !== undefined && Math.hypot(lane[6] - row[row.length - 2], lane[7] - row[row.length - 1]) > GAP
	return ends_before
		? { row: [...row, lane[6], lane[7]], highs: highs === undefined ? undefined : [...highs, network.heights[row[3]][0]] }
		: { row, highs }
}

// the places of a path at equal steps of about a metre; highs: the heights of its row's points in decimetres, or undefined
function path_of(row, number, streets, ends, meets, highs) {
	const [street, kind, from, to, turn, wide] = row
	const count = (row.length - 6) / 2
	let long = 0
	for (let index = 1; index < count; index += 1) {
		long += Math.hypot(row[6 + index * 2] - row[4 + index * 2], row[7 + index * 2] - row[5 + index * 2]) / 100
	}
	const pieces = Math.max(1, Math.round(long))
	const step = long / pieces
	const x = new Float32Array(pieces + 1)
	const z = new Float32Array(pieces + 1)
	const y = highs === undefined ? undefined : new Float32Array(pieces + 1)
	let corner = 1
	let before = 0
	let piece = count > 1 ? Math.hypot(row[8] - row[6], row[9] - row[7]) / 100 : 0
	const low = [Infinity, Infinity]
	const high = [-Infinity, -Infinity]
	for (let index = 0; index <= pieces; index += 1) {
		const along = Math.min(long, index * step)
		while (corner < count - 1 && along > before + piece) {
			before += piece
			corner += 1
			piece = Math.hypot(row[6 + corner * 2] - row[4 + corner * 2], row[7 + corner * 2] - row[5 + corner * 2]) / 100
		}
		const share = piece > 0 ? Math.min(1, (along - before) / piece) : 0
		x[index] = (row[4 + corner * 2] + (row[6 + corner * 2] - row[4 + corner * 2]) * share) / 100
		z[index] = (row[5 + corner * 2] + (row[7 + corner * 2] - row[5 + corner * 2]) * share) / 100
		if (y !== undefined) {
			y[index] = (highs[corner - 1] + (highs[Math.min(corner, count - 1)] - highs[corner - 1]) * share) / 10
		} else {
			// all streets lie on the one ground
		}
		low[0] = Math.min(low[0], x[index])
		low[1] = Math.min(low[1], z[index])
		high[0] = Math.max(high[0], x[index])
		high[1] = Math.max(high[1], z[index])
	}
	const [controller, phase, rank, out] = ends
	const { name, limit } = streets[street]
	return { number, kind, street: name, limit: limit / 3.6, from, to, turn, wide: wide === 1, controller, phase, rank, long, step, x, y, z, allowed: new Float32Array(pieces + 1), mean: 0, next: [], meets, stops: [], over: [], out: out === 1, reach: out === 1 ? FAR : long, reach_wide: out === 1 ? FAR : long, worth: 1, low, high, lies: false }
}

// the place of a track nearest to x, z, looked for no further off than reach: { far, x, z }
function nearest_on(track, x, z, reach) {
	const best = { far: reach, x, z }
	let index = 0
	while (index < track.x.length) {
		const far = Math.hypot(track.x[index] - x, track.z[index] - z)
		if (far < best.far) {
			best.far = far
			best.x = track.x[index]
			best.z = track.z[index]
		} else {
			// further off
		}
		// no place before that many steps can be nearer
		index += Math.max(1, Math.floor((far - best.far) / track.step))
	}
	return best
}

// two tracks side by side that the map draws nearer to each other than two trams are wide: each goes half of what is missing aside
function set_tracks_apart(tracks) {
	const moved = []
	for (const track of tracks) {
		for (const other of tracks.filter((one) => one !== track && one.low[0] < track.high[0] + TRAMS_PASS && one.high[0] > track.low[0] - TRAMS_PASS && one.low[1] < track.high[1] + TRAMS_PASS && one.high[1] > track.low[1] - TRAMS_PASS)) {
			for (let index = 0; index < track.x.length; index += 1) {
				const near = nearest_on(other, track.x[index], track.z[index], TRAMS_PASS)
				if (near.far < TRAMS_PASS && near.far > MEET) {
					const aside = (TRAMS_PASS - near.far) / 2 * Math.min(1, (near.far - MEET) / 0.3) / near.far
					moved.push({ track, index, x: (track.x[index] - near.x) * aside, z: (track.z[index] - near.z) * aside })
				} else {
					// far enough, or one track from there on
				}
			}
		}
	}
	for (const { track, index, x, z } of moved) {
		track.x[index] += x
		track.z[index] += z
	}
}

// how fast each place of a path may be passed: by its bend, and by the bends that come after it
function set_speeds(path) {
	const { x, z, allowed, step } = path
	const last = allowed.length - 1
	for (let index = 0; index <= last; index += 1) {
		const one = Math.max(0, index - 3)
		const two = Math.min(last, index + 3)
		const in_x = x[index] - x[one]
		const in_z = z[index] - z[one]
		const out_x = x[two] - x[index]
		const out_z = z[two] - z[index]
		const far = (Math.hypot(in_x, in_z) + Math.hypot(out_x, out_z)) / 2
		const turned = Math.abs(Math.atan2(in_x * out_z - in_z * out_x, in_x * out_x + in_z * out_z))
		const bend = far > 0.5 && index > one && two > index ? turned / far : 0
		allowed[index] = Math.max(SLOWEST, Math.min(path.limit, Math.sqrt(SIDEWAYS / Math.max(bend, 0.0001))))
	}
	let seconds = 1 / allowed[last]
	for (let index = last - 1; index >= 0; index -= 1) {
		allowed[index] = Math.min(allowed[index], Math.sqrt(allowed[index + 1] * allowed[index + 1] + 2 * BRAKED * step))
		seconds += 1 / allowed[index]
	}
	path.mean = allowed.length / seconds
}

// how far one can drive on from each path's start, for all and for those that need a wide way
function set_reaches(paths) {
	let changed = true
	for (let round = 0; changed && round < 200; round += 1) {
		changed = false
		for (const path of paths) {
			let best = 0
			let best_wide = 0
			for (const number of path.next) {
				best = Math.max(best, paths[number].reach)
				best_wide = Math.max(best_wide, paths[number].wide ? paths[number].reach_wide : 0)
			}
			const reach = Math.min(FAR, path.long + best)
			const reach_wide = Math.min(FAR, path.long + best_wide)
			if (reach > path.reach + 0.5 || reach_wide > path.reach_wide + 0.5) {
				path.reach = reach
				path.reach_wide = reach_wide
				changed = true
			} else {
				// as it was
			}
		}
	}
}

// degrees between the way a path begins and the way it ends
function turned_by(path) {
	const last = path.x.length - 1
	const near = Math.min(3, last)
	const in_x = path.x[near] - path.x[0]
	const in_z = path.z[near] - path.z[0]
	const out_x = path.x[last] - path.x[last - near]
	const out_z = path.z[last] - path.z[last - near]
	return Math.abs(Math.atan2(in_x * out_z - in_z * out_x, in_x * out_x + in_z * out_z)) * 180 / Math.PI
}

// what each path is worth to who chooses his way: little where he would have to turn round
function set_worths(paths) {
	const own = paths.map((path) => (path.kind === THROUGH && turned_by(path) > BACK ? TURNED_BACK : 1))
	let changed = true
	for (let round = 0; changed && round < 60; round += 1) {
		changed = false
		for (const path of paths) {
			const best = path.next.reduce((most, number) => Math.max(most, paths[number].worth), 0)
			const worth = path.kind === TRACK ? 1 : own[path.number] * (path.next.length > 0 ? best : path.out ? 1 : TURNED_BACK)
			changed = changed || worth < path.worth - 0.001
			path.worth = Math.min(path.worth, worth)
		}
	}
	// back is back: a second turn further on makes a way no worse
	for (const path of paths) {
		path.worth = Math.max(path.worth, TURNED_BACK)
	}
}

// says of a lane, and of a way through a crossing that comes from elsewhere and does not lead into it, that they lie over each other,
// where both end at one place
function set_lying(paths) {
	const throughs = paths.filter((path) => path.kind === THROUGH)
	for (const lane of paths.filter((path) => path.kind === LANE)) {
		const x = lane.x[lane.x.length - 1]
		const z = lane.z[lane.z.length - 1]
		for (const way of throughs) {
			const last = way.x.length - 1
			if (Math.abs(way.x[last] - x) < LIES && Math.abs(way.z[last] - z) < LIES && way.from !== lane.number && way.to !== lane.number) {
				lane.lies = true
				way.lies = true
			} else {
				// they end apart, or one leads into the other
			}
		}
	}
}

// where a tram's front halts so that nothing of it stands on a way across its track: at the stop, or at the nearer end of what it blocks
function halt_beside_ways(along, meets, long) {
	const blocked = []
	for (const { from, to } of [...meets].sort((one, two) => one.from - two.from)) {
		const last = blocked[blocked.length - 1]
		if (last !== undefined && from - LEFT_FREE < last.to) {
			last.to = Math.max(last.to, to + TRAM.long + LEFT_FREE)
		} else {
			blocked.push({ from: from - LEFT_FREE, to: to + TRAM.long + LEFT_FREE })
		}
	}
	const within = blocked.find(({ from, to }) => along > from && along < to)
	const before = within === undefined || within.from < TRAM.long ? undefined : within.from
	const behind = within === undefined || within.to > long - 2 ? undefined : within.to
	return before !== undefined && (behind === undefined || along - before < behind - along) ? before : behind ?? along
}

export function ways_of(road) {
	const network = road === undefined ? undefined : road.network
	let ways = undefined
	if (network !== undefined) {
		const paths = network.paths.map(function made(first, number) {
			const { row, highs } = up_to_lane(network, number)
			return path_of(row, number, road.streets, network.ends[number], network.meets[number], highs)
		})
		set_tracks_apart(paths.filter((path) => path.kind === TRACK))
		for (const path of paths) {
			set_speeds(path)
			if (path.kind === THROUGH) {
				paths[path.from].next.push(path.number)
				path.next.push(path.to)
			} else {
				// a lane's ways on are told by those that begin at it
			}
		}
		set_reaches(paths)
		set_worths(paths)
		set_lying(paths)
		for (const [number, along] of [...network.stops, ...network.tram_stops]) {
			if (along < paths[number].long - 2) {
				paths[number].stops.push(along)
			} else {
				// past its end
			}
		}
		const tracks = paths.filter((path) => path.kind === TRACK).map((path) => ({ path, lights: network.tram_lights.filter((one) => one[0] === path.number).map((one) => ({ along: one[1], controller: one[2], phase: one[3] })), meets: [] }))
		for (const [number, rows] of network.tram_meets) {
			const track = tracks.find((one) => one.path.number === number)
			for (const [through, from, to] of rows) {
				track.meets.push({ through, from, to })
				paths[through].over.push({ track, from, to })
			}
		}
		for (const { path, meets } of tracks) {
			path.stops = path.stops.map((along) => halt_beside_ways(along, meets, path.long))
		}
		// each drive has clocks of its own: they are moved for the player (traffic_hurry.js)
		ways = { paths, tracks, controllers: network.controllers.map((controller) => [...controller]), posts: network.posts, zones: new Map() }
	} else {
		// no one drives there
	}
	return ways
}

export function point_on(path, along, out) {
	const place = Math.max(0, along / path.step)
	const last = path.x.length - 1
	const index = Math.min(last - 1, Math.floor(place))
	const share = Math.min(1, place - index)
	out.x = path.x[index] + (path.x[index + 1] - path.x[index]) * share
	out.z = path.z[index] + (path.z[index + 1] - path.z[index]) * share
	out.y = path.y === undefined ? undefined : path.y[index] + (path.y[index + 1] - path.y[index]) * share
}

export function fastest_at(path, along) {
	return path.allowed[Math.min(path.allowed.length - 1, Math.max(0, Math.round(along / path.step)))]
}
