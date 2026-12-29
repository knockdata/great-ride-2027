// game/drive/panel_map.jsx — the arithmetic of the start's map (map.jsx): the city read from its map.json and made ready to draw.
//
//   city_of(map)                            the city ready to draw, from map.json: with its drive's loop, places, turns, and shown (the box
//                                           round it)
//   loop_pieces(drive, scale, narrowest)    a drive's pieces, at least so many points wide at that zoom
//   place_tapped(city, x, z, scale)         the place whose pin is under a tap at x, z (metres) at so many points a metre, or undefined
import { translate } from "lib/language.js"

// how near a tap must be to a pin, in points
const PIN_REACH = 26

// whether c is inside the triangle a b d (all [x, z]), its corners not counted
function inside(point, first, second, third) {
	const one = (second[0] - first[0]) * (point[1] - first[1]) - (second[1] - first[1]) * (point[0] - first[0])
	const two = (third[0] - second[0]) * (point[1] - second[1]) - (third[1] - second[1]) * (point[0] - second[0])
	const three = (first[0] - third[0]) * (point[1] - third[1]) - (first[1] - third[1]) * (point[0] - third[0])
	return one > 0 && two > 0 && three > 0
}

// a ring cut into triangles, their corners pushed onto into as x, z pairs: a corner no other corner lies in is cut off,
// again and again
function cut_ring(ring, into) {
	let area = 0
	for (let index = 0; index < ring.length; index += 1) {
		const next = ring[(index + 1) % ring.length]
		area += ring[index][0] * next[1] - next[0] * ring[index][1]
	}
	const left = area > 0 ? [...ring] : [...ring].reverse()
	let at = 0
	let tries = 0
	while (left.length > 2 && tries <= left.length) {
		const before = left[(at + left.length - 1) % left.length]
		const corner = left[at % left.length]
		const after = left[(at + 1) % left.length]
		const turns = (corner[0] - before[0]) * (after[1] - before[1]) - (corner[1] - before[1]) * (after[0] - before[0])
		if (turns >= 0 && left.some((point) => inside(point, before, corner, after)) === false) {
			into.push(before[0], before[1], corner[0], corner[1], after[0], after[1])
			left.splice(at % left.length, 1)
			tries = 0
		} else {
			at += 1
			tries += 1
		}
		at = at % Math.max(left.length, 1)
	}
}

// many rings as one list of triangles
function triangles_of(rings) {
	const corners = []
	for (const ring of rings ?? []) {
		cut_ring(ring, corners)
	}
	return new Float32Array(corners)
}

// streets' pieces as canvas.lines takes them: x1, y1, x2, y2, width a piece
function pieces_of(streets, wider) {
	const numbers = []
	for (const street of streets) {
		for (let index = 1; index < street.line.length; index += 1) {
			numbers.push(street.line[index - 1][0], street.line[index - 1][1], street.line[index][0], street.line[index][1], street.width + wider)
		}
	}
	return new Float32Array(numbers)
}

// the water's shores, drawn in the water's colour: they close the seams where map.json cut a ring in two round an island
function shores_of(rings) {
	return pieces_of((rings ?? []).map((ring) => ({ line: [...ring, ring[0]], width: 4 })), 0)
}

export function loop_pieces(drive, scale, narrowest) {
	return pieces_of(drive.loop.length > 1 ? [{ line: drive.loop, width: Math.max(5, narrowest / scale) }] : [], 0)
}

// the straight stretches of a street's line, where a name can be written along it: its middle, its angle, its length
function stretches_of(line) {
	const found = []
	let start = 0
	let length = 0
	let first = 0
	function end_at(index) {
		const from = line[start]
		const to = line[index]
		let angle = Math.atan2(to[1] - from[1], to[0] - from[0])
		if (angle > Math.PI / 2) {
			angle -= Math.PI
		} else if (angle < -Math.PI / 2) {
			angle += Math.PI
		} else {
			// reads left to right already
		}
		found.push({ x: (from[0] + to[0]) / 2, z: (from[1] + to[1]) / 2, angle, length })
		start = index
		length = 0
	}
	for (let index = 1; index < line.length; index += 1) {
		const piece = Math.hypot(line[index][0] - line[index - 1][0], line[index][1] - line[index - 1][1])
		const direction = Math.atan2(line[index][1] - line[index - 1][1], line[index][0] - line[index - 1][0])
		if (index - 1 === start) {
			first = direction
		} else if (Math.abs(Math.atan2(Math.sin(direction - first), Math.cos(direction - first))) > 0.25) {
			end_at(index - 1)
			first = direction
		} else {
			// still straight
		}
		length += piece
	}
	if (line.length > 1) {
		end_at(line.length - 1)
	} else {
		// a point is no street
	}
	return found
}

// each name once, with its longest stretches first; the names with the most road first
function names_of(streets) {
	const found = new Map()
	for (const street of streets) {
		if (street.name !== undefined && street.name !== "") {
			const entry = found.get(street.name) ?? { name: street.name, stretches: [], length: 0, drive: false }
			for (const stretch of stretches_of(street.line)) {
				entry.stretches.push(stretch)
				entry.length += stretch.length
			}
			entry.drive = entry.drive || street.drive !== false
			found.set(street.name, entry)
		} else {
			// a way without a name
		}
	}
	const names = [...found.values()]
	for (const entry of names) {
		entry.stretches.sort((one, other) => other.length - one.length)
	}
	names.sort((one, other) => (other.drive ? 1 : 0) - (one.drive ? 1 : 0) || other.length - one.length)
	return names
}

// the box round the loop and the places, which the map shows at first
function around(points) {
	let west = Infinity
	let north = Infinity
	let east = -Infinity
	let south = -Infinity
	for (const [x, z] of points) {
		west = Math.min(west, x)
		north = Math.min(north, z)
		east = Math.max(east, x)
		south = Math.max(south, z)
	}
	return points.length > 0 ? { west, north, east, south } : { west: -500, north: -500, east: 500, south: 500 }
}

export function city_of(map) {
	const [{ loop, places, turns }] = map.drives
	const roads = map.streets.filter((street) => street.drive !== false)
	const walks = map.streets.filter((street) => street.drive === false)
	const [west, north, east, south] = map.bounds
	return {
		loop,
		places: places.map((place) => ({ ...place, name: translate(place.name) })),
		turns,
		shown: around([...loop, ...places.map((place) => [place.x, place.z])]),
		bounds: { west, north, east, south },
		water: triangles_of(map.water),
		shores: shores_of(map.water),
		green: triangles_of(map.green),
		houses: triangles_of(map.houses),
		casings: pieces_of(roads, 2.4),
		surfaces: pieces_of(roads, 0),
		walks: pieces_of(walks, 0),
		names: names_of(map.streets),
	}
}

export function place_tapped(city, x, z, scale) {
	const away = (place) => Math.hypot(place.x - x, place.z - z) * scale
	return city.places.filter((place) => away(place) < PIN_REACH).sort((one, other) => away(one) - away(other))[0]
}
