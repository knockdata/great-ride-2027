// game/road/road.js — the ground a car can stand on (1223-6), read from assets/road.bin (written by
// tools/city/drive/drive_map.py): how high it is, what it is, and which street and lane is there.
//
//   read_road(bytes)                    the road
//   ground_at(road, x, z, y)            its height there, metres over the sea
//   kind_at(road, x, z, y)              NOTHING, ROAD, PAVEMENT (a kerb up: pavements, squares, traffic islands), GRASS,
//                                       SOLID (a house, a wall, a tree, a railing) or WATER
//   street_at(road, x, z, heading, y)   { name, limit (km an hour), lane: { x, z, heading, y } (the middle of the nearest lane
//                                       that goes this way), away (metres to it) }, or undefined
//   beside_lane(road, x, z, metres)     whether a lane's middle, either way, is within so many metres (REACH at most)
//   lanes_near(road, x, z, reach)       all lanes about so many metres round a place, as few straight lines, to be drawn on a map:
//                                       [{ x, z, end_x, end_z }]
//   on_lane(road, start)                a place picked on the map ({ x, y, z, heading }) moved onto its lane
//   lanes_back(road, start, reach)      the places beside start ({ x, y, z, heading }) on lanes that go the other way, the one to
//                                       turn round to first: on a lane of the same street within reach metres (its other side,
//                                       or its other carriageway), nearest first; after them the other lane of its own two
//                                       way record right beside (a street without a name); [] on a one way street
// Where streets lie over each other (a bridge over a street that is driven too: Chongqing) a square has a storey for each. y is
// about how high the one who asks is, and the storey nearest to it is meant; where all of them lie far below him or over him there
// is nothing: no one drives off a deck. Left out, the lowest storey is meant. A city without storeys needs no y.
// The road also has signals and zebras: [[x, z]], where the map has traffic lights and zebra crossings; and network, where the
// other traffic drives (traffic_ways.js reads it; undefined in a road.bin without one).
import { inflateSync } from "fflate"

export const NOTHING = 0
export const ROAD = 1
export const PAVEMENT = 2
export const GRASS = 3
export const SOLID = 4
export const WATER = 5

// a square's side in metres, its kinds' cells of half a metre along it, its heights at the whole metres along it
const SQUARE = 64
const CELLS = 128
const NODES = 64
// the lanes' pieces are looked for in buckets of this many metres, and no further than this from the car
const BUCKET = 32
const REACH = 12
// on a map a lane may lie so far beside its place, metres
const STRAIGHT = 0.4
// how many squares are kept unpacked, 28 KB each: the traffic round the car stands on all those within 250 metres of it
const KEPT = 144
// ground and vehicles further than this below or over the one who asks are on another storey, metres
export const STOREY = 3
// a height that is not known
const UNKNOWN = -32768
// one storey's keys lie so far from the next one's
const STOREY_KEYS = 8192 * 8192

// one number for a column and a row, both of which may be below zero
function key_of(column, row) {
	return (column + 4096) * 8192 + row + 4096
}

// notes a lane's piece in every bucket it comes near
function note_piece(buckets, piece) {
	const low_column = Math.floor((Math.min(piece.x, piece.end_x) - REACH) / BUCKET)
	const high_column = Math.floor((Math.max(piece.x, piece.end_x) + REACH) / BUCKET)
	const low_row = Math.floor((Math.min(piece.z, piece.end_z) - REACH) / BUCKET)
	const high_row = Math.floor((Math.max(piece.z, piece.end_z) + REACH) / BUCKET)
	for (let column = low_column; column <= high_column; column += 1) {
		for (let row = low_row; row <= high_row; row += 1) {
			const key = key_of(column, row)
			const bucket = buckets.get(key)
			if (bucket === undefined) {
				buckets.set(key, [piece])
			} else {
				bucket.push(piece)
			}
		}
	}
}

function buckets_of(lanes, streets, heights) {
	const buckets = new Map()
	for (const [number, lane] of lanes.entries()) {
		const street = streets[lane[0]]
		const high = heights?.[number]
		for (let index = 1; index + 3 < lane.length; index += 2) {
			const x = lane[index] / 10
			const z = lane[index + 1] / 10
			const end_x = lane[index + 2] / 10
			const end_z = lane[index + 3] / 10
			const long = Math.hypot(end_x - x, end_z - z)
			if (long > 0) {
				const at = (index - 1) / 2
				const [y, end_y] = high === undefined ? [undefined, undefined] : [high[at] / 10, high[at + 1] / 10]
				note_piece(buckets, { x, z, end_x, end_z, long, heading: (Math.atan2(end_x - x, z - end_z) * 180 / Math.PI + 360) % 360, street, y, end_y })
			} else {
				// two points on one place have no way to run
			}
		}
	}
	return buckets
}

// whether a lane's points between two of them lie on the straight line from the one to the other
function runs_straight(lane, first, last) {
	const [x, z] = [lane[first], lane[first + 1]]
	const [along_x, along_z] = [lane[last] - x, lane[last + 1] - z]
	const most = STRAIGHT * 10 * Math.hypot(along_x, along_z)
	let straight = true
	for (let index = first + 2; index < last && straight; index += 2) {
		straight = Math.abs((lane[index] - x) * along_z - (lane[index + 1] - z) * along_x) <= most
	}
	return straight
}

// the lanes as few lines, in the buckets of the places they come near
function drawn_of(lanes) {
	const buckets = new Map()
	for (const lane of lanes) {
		let first = 1
		for (let index = 3; index + 1 < lane.length; index += 2) {
			if (index + 3 >= lane.length || runs_straight(lane, first, index + 2) === false) {
				note_piece(buckets, { x: lane[first] / 10, z: lane[first + 1] / 10, end_x: lane[index] / 10, end_z: lane[index + 1] / 10 })
				first = index
			} else {
				// straight on
			}
		}
	}
	return buckets
}

export function read_road(bytes) {
	const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true)
	const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + length)))
	// every square stays packed until the car comes to it, so the city may grow and the memory does not
	const squares = new Map()
	let storeys = 1
	for (const [column, row, kind, from, size, storey] of header.squares) {
		squares.set(key_of(column, row) + (storey ?? 0) * STOREY_KEYS, { kind, from: 8 + length + from, size })
		storeys = Math.max(storeys, (storey ?? 0) + 1)
	}
	return { bytes, squares, storeys, unpacked: new Map(), buckets: buckets_of(header.lanes, header.streets, header.lane_heights), drawn: drawn_of(header.lanes), signals: header.signals, zebras: header.zebras, streets: header.streets, network: header.network }
}

// a square's kinds and heights, unpacked
function unpack(road, square) {
	const stream = inflateSync(road.bytes.subarray(square.from, square.from + square.size))
	const kinds = stream.slice(0, CELLS * CELLS)
	const heights = new Int16Array(NODES * NODES)
	let from = CELLS * CELLS
	for (let row = 0; row < NODES; row += 1) {
		let height = 0
		for (let node = 0; node < NODES; node += 1) {
			height = (height + stream[from] + stream[from + 1] * 256) & 65535
			from += 2
			heights[row * NODES + node] = height
		}
	}
	return { kinds, heights }
}

// the square at a column and a row: undefined outside the city, else its kind (-1: cells of their own, in kinds and heights)
function square_at(road, column, row, storey) {
	const key = key_of(column, row) + storey * STOREY_KEYS
	let answer = road.unpacked.get(key)
	if (answer === undefined) {
		const square = road.squares.get(key)
		if (square !== undefined && square.kind < 0) {
			if (road.unpacked.size >= KEPT) {
				road.unpacked.clear()
			} else {
				// there is room
			}
			const { kinds, heights } = unpack(road, square)
			answer = { kind: -1, kinds, heights }
			road.unpacked.set(key, answer)
		} else {
			answer = square
		}
	} else {
		// unpacked before
	}
	return answer
}

// what a storey has at a place
function kind_on(road, x, z, storey) {
	const column = Math.floor(x / SQUARE)
	const row = Math.floor(z / SQUARE)
	const square = square_at(road, column, row, storey)
	let answer = NOTHING
	if (square !== undefined && square.kind < 0) {
		answer = square.kinds[Math.floor((z - row * SQUARE) * 2) * CELLS + Math.floor((x - column * SQUARE) * 2)]
	} else if (square !== undefined) {
		answer = square.kind
	} else {
		// outside the city
	}
	return answer
}

// a storey's height at a whole metre, or undefined where it holds none
function height_on(road, x, z, storey) {
	const column = Math.floor(x / SQUARE)
	const row = Math.floor(z / SQUARE)
	const square = square_at(road, column, row, storey)
	let answer = undefined
	if (square !== undefined && square.kind < 0) {
		const height = square.heights[(z - row * SQUARE) * NODES + (x - column * SQUARE)]
		answer = height === UNKNOWN ? undefined : height / 100
	} else {
		// no heights there
	}
	return answer
}

// the height at a whole metre that is nearest to y, of all storeys; undefined where every one lies on another storey
function height_near(road, x, z, y) {
	let answer = undefined
	let least = STOREY
	for (let storey = 0; storey < road.storeys; storey += 1) {
		const height = height_on(road, x, z, storey)
		if (height !== undefined && Math.abs(height - y) < least) {
			answer = height
			least = Math.abs(height - y)
		} else {
			// far over or under it, or not known
		}
	}
	return answer
}

// how far a storey's ground is over or under y near a place, metres; undefined where it holds no height
function away_on(road, x, z, storey, y) {
	const west = Math.floor(x)
	const north = Math.floor(z)
	const height = height_on(road, west, north, storey) ?? height_on(road, west + 1, north, storey) ?? height_on(road, west, north + 1, storey) ?? height_on(road, west + 1, north + 1, storey)
	return height === undefined ? undefined : Math.abs(height - y)
}

export function kind_at(road, x, z, y) {
	let answer = kind_on(road, x, z, 0)
	if (road.storeys > 1 && y !== undefined) {
		// what lies nearest to this height; a square that is all water or all house has no height, and gives way to a deck over it
		let least = STOREY
		answer = NOTHING
		for (let storey = 0; storey < road.storeys; storey += 1) {
			const kind = kind_on(road, x, z, storey)
			const away = kind === NOTHING ? STOREY : away_on(road, x, z, storey, y) ?? STOREY - 0.01
			if (away < least) {
				answer = kind
				least = away
			} else {
				// another storey is meant, or none
			}
		}
	} else {
		// one storey alone
	}
	return answer
}

// the height at a whole metre: of the storey nearest to y, or of the lowest one that has ground there
function corner_height(road, x, z, y) {
	return road.storeys > 1 && y !== undefined ? height_near(road, x, z, y) : height_on(road, x, z, 0) ?? height_on(road, x, z, 1)
}

export function ground_at(road, x, z, y) {
	const west = Math.floor(x)
	const north = Math.floor(z)
	// each corner by itself: where a deck meets the street that leads onto it, they are not on one storey
	const north_west = corner_height(road, west, north, y)
	const north_east = corner_height(road, west + 1, north, y)
	const south_west = corner_height(road, west, north + 1, y)
	const south_east = corner_height(road, west + 1, north + 1, y)
	const some = north_west ?? north_east ?? south_west ?? south_east
	let answer = 0
	if (some !== undefined) {
		// at the city's edge and at a deck's a height that is missing takes a neighbour's
		const across = x - west
		const down = z - north
		const upper = (north_west ?? some) * (1 - across) + (north_east ?? some) * across
		const lower = (south_west ?? some) * (1 - across) + (south_east ?? some) * across
		answer = upper * (1 - down) + lower * down
	} else if (y !== undefined) {
		// nothing lies near that height: the lowest storey's
		answer = ground_at(road, x, z)
	} else {
		// outside the city
	}
	return answer
}

// whether a lane's piece lies at a height; without heights every one does
function is_at(piece, y) {
	return piece.y === undefined || y === undefined || Math.abs((piece.y + piece.end_y) / 2 - y) < STOREY
}

export function street_at(road, x, z, heading, y) {
	const bucket = road.buckets.get(key_of(Math.floor(x / BUCKET), Math.floor(z / BUCKET)))
	let best = undefined
	let best_away = REACH
	let best_share = 0
	if (bucket !== undefined) {
		for (const piece of bucket) {
			const turned = Math.abs(((piece.heading - heading) % 360 + 540) % 360 - 180)
			if (turned <= 90 && is_at(piece, y)) {
				const along_x = piece.end_x - piece.x
				const along_z = piece.end_z - piece.z
				const share = Math.max(0, Math.min(1, ((x - piece.x) * along_x + (z - piece.z) * along_z) / (piece.long * piece.long)))
				const away = Math.hypot(piece.x + along_x * share - x, piece.z + along_z * share - z)
				if (away < best_away) {
					best = piece
					best_away = away
					best_share = share
				} else {
					// a nearer one is known
				}
			} else {
				// it goes the other way
			}
		}
	} else {
		// no lane near
	}
	let answer = undefined
	if (best !== undefined) {
		const lane = { x: best.x + (best.end_x - best.x) * best_share, z: best.z + (best.end_z - best.z) * best_share, heading: best.heading, y: best.y === undefined ? undefined : best.y + (best.end_y - best.y) * best_share }
		answer = { name: best.street.name, limit: best.street.limit, street: best.street, lane, away: best_away }
	} else {
		// no lane goes this way near here
	}
	return answer
}

export function lanes_near(road, x, z, reach) {
	const found = new Set()
	for (let column = Math.floor((x - reach) / BUCKET); column <= Math.floor((x + reach) / BUCKET); column += 1) {
		for (let row = Math.floor((z - reach) / BUCKET); row <= Math.floor((z + reach) / BUCKET); row += 1) {
			for (const piece of road.drawn.get(key_of(column, row)) ?? []) {
				found.add(piece)
			}
		}
	}
	return [...found]
}

export function beside_lane(road, x, z, metres) {
	const bucket = road.buckets.get(key_of(Math.floor(x / BUCKET), Math.floor(z / BUCKET))) ?? []
	return bucket.some(function is_near(piece) {
		const along_x = piece.end_x - piece.x
		const along_z = piece.end_z - piece.z
		const share = Math.max(0, Math.min(1, ((x - piece.x) * along_x + (z - piece.z) * along_z) / (piece.long * piece.long)))
		return Math.hypot(piece.x + along_x * share - x, piece.z + along_z * share - z) < metres
	})
}

// how far from straight back a lane may head to be the way back, degrees
const BACK_WITHIN = 40

export function lanes_back(road, start, reach) {
	const here = street_at(road, start.x, start.z, start.heading, start.y)
	const name = here === undefined ? "" : here.name
	// its own record holds the way back of a two way street without a name; a one way record holds ramps both ways
	const two_way = here !== undefined && here.street.oneway !== true ? here.street : undefined
	// every piece once, though it is in several buckets
	const pieces = new Map()
	for (let column = Math.floor((start.x - reach) / BUCKET); column <= Math.floor((start.x + reach) / BUCKET); column += 1) {
		for (let row = Math.floor((start.z - reach) / BUCKET); row <= Math.floor((start.z + reach) / BUCKET); row += 1) {
			for (const piece of road.buckets.get(key_of(column, row)) ?? []) {
				pieces.set(piece, true)
			}
		}
	}
	const found = []
	for (const piece of pieces.keys()) {
		const turned = Math.abs(((piece.heading - start.heading) % 360 + 540) % 360 - 180)
		if (turned >= 180 - BACK_WITHIN && is_at(piece, start.y)) {
			const along_x = piece.end_x - piece.x
			const along_z = piece.end_z - piece.z
			const share = Math.max(0, Math.min(1, ((start.x - piece.x) * along_x + (start.z - piece.z) * along_z) / (piece.long * piece.long)))
			const x = piece.x + along_x * share
			const z = piece.z + along_z * share
			const away = Math.hypot(x - start.x, z - start.z)
			const same = name !== "" && piece.street.name === name
			const own = two_way !== undefined && piece.street === two_way && away < REACH
			if (same && away < reach || own) {
				const y = piece.y === undefined ? undefined : piece.y + (piece.end_y - piece.y) * share
				found.push({ same, away, start: { ...start, x, y, z, heading: piece.heading } })
			} else {
				// too far to be this street's way back
			}
		} else {
			// it does not go back, or lies on another storey
		}
	}
	found.sort((one, other) => (other.same ? 1 : 0) - (one.same ? 1 : 0) || one.away - other.away)
	return found.map((each) => each.start)
}

// a start ({ x, y, z, heading }) on the lane beside it that goes its way; where none does (a one way street), on the one there is,
// looking along that; as it was where no lane is near
export function on_lane(road, start) {
	const found = street_at(road, start.x, start.z, start.heading, start.y) ?? street_at(road, start.x, start.z, start.heading + 180, start.y)
	return found === undefined ? start : { ...start, x: found.lane.x, z: found.lane.z, heading: found.lane.heading }
}
