// game/drive/seat_map.js — the car's own screen beside the steering wheel (1223-6): the streets round the car, its way ahead up, the way
// that is told in colour, over them what is next on it, under them the street it is on.
//
//   map_marks(instruments, shown)    the marks of that screen (seat_instruments.js marks_draw). shown: { place, heading, speed (metres a
//                                    second), street, engine, road (road.js), guide (guide_step's answer, or undefined), way (guide.js
//                                    guide_line), half (half the glass's width and height), through (how much its ground covers, 0 to 1) }
//
// The glass is measured in millimetres from its middle, x right, y up: 202 x 135 where no half is given.
import { keep_words, words_wide, write, mark, line_mark, head_mark, BOX, WHITE } from "game/drive/seat_instruments.js"
import { shape_of, metres_words } from "game/drive/guide_sign.js"
import { lanes_near } from "game/road/road.js"
import { translate } from "lib/language.js"

// half its width and height
export const HALF = [101, 67.5]
const GROUND = [0.045, 0.06, 0.08, 1]
const BAND = [0.02, 0.028, 0.038, 1]
const STREET = [0.30, 0.35, 0.41, 1]
// where the road is seen through the ground
const STREET_THROUGH = [0.66, 0.71, 0.77, 1]
const WAY = [0.22, 0.56, 1, 1]
const ARROW = [1, 0.71, 0.19, 1]
const FAINT = [0.50, 0.39, 0.19, 1]
const AFTER = [0.80, 0.84, 0.88, 1]
const SMOKED = [0.62, 0.68, 0.74, 1]
// the band at the top with what is next, and the one at the foot with the street's name, millimetres high
const NEXT_HIGH = 46
const NAME_HIGH = 20
// the car stands so far over the foot's band
const CAR_UP = 12
// metres a millimetre: standing, and more for each metre a second
const SCALE = 1.7
const SCALE_FASTER = 0.09
// half a lane, metres; and no line thinner than this, millimetres
const LANE_HALF = 1.8
const THINNEST = 0.7
// the lanes are gathered from so much further, metres, and again once the car used that up
const GATHER = 25

let gathered = undefined

// the lanes within reach, kept until the car is somewhere else
function lanes_round(road, x, z, reach) {
	if (gathered === undefined || gathered.road !== road || gathered.reach < reach + Math.hypot(gathered.x - x, gathered.z - z)) {
		gathered = { road, x, z, reach: reach + GATHER, lanes: lanes_near(road, x, z, reach + GATHER) }
	} else {
		// still round the car
	}
	return gathered.lanes
}

// a line cut to what lies between low and high ([x, y] each), or undefined where none of it does (Liang and Barsky's way)
function cut(from_x, from_y, to_x, to_y, low, high) {
	let first = 0
	let last = 1
	for (const [begins, along, least, most] of [[from_x, to_x - from_x, low[0], high[0]], [from_y, to_y - from_y, low[1], high[1]]]) {
		if (Math.abs(along) > 0.0001) {
			const [one, other] = [(least - begins) / along, (most - begins) / along]
			first = Math.max(first, Math.min(one, other))
			last = Math.min(last, Math.max(one, other))
		} else {
			last = begins < least || begins > most ? -1 : last
		}
	}
	return first < last ? [from_x + (to_x - from_x) * first, from_y + (to_y - from_y) * first, from_x + (to_x - from_x) * last, from_y + (to_y - from_y) * last] : undefined
}

// an arrow of guide_sign.js as marks, size millimetres high, its left edge at x and its middle at y
function arrow_marks(marks, what, x, y, size, color) {
	const scale = size / 24
	const { main, head, faint } = shape_of(what)
	const half = size * 0.065
	function lines(points, thick, own) {
		for (let index = 0; index + 3 < points.length; index += 2) {
			line_mark(marks, x + points[index] * scale, y + size / 2 - points[index + 1] * scale, x + points[index + 2] * scale, y + size / 2 - points[index + 3] * scale, thick, thick, own)
		}
	}
	lines(faint, half * 0.8, FAINT)
	lines(main, half, color)
	const [tip_x, tip_y, points] = head
	const way = points * Math.PI / 180
	head_mark(marks, x + tip_x * scale, y + size / 2 - tip_y * scale, Math.cos(way), -Math.sin(way), 9 * scale, 6.6 * scale, color)
}

// a street's name, cut where it is longer than its room; its word is on the sheet then
function fitting(instruments, name, high, room) {
	keep_words(instruments, [name])
	let shown = name
	if (words_wide(instruments, [name], high) > room) {
		shown = `${name.slice(0, Math.max(3, Math.floor(name.length * room / words_wide(instruments, [name], high)) - 1))}…`
	} else {
		// all of it
	}
	return shown
}

export function map_marks(instruments, shown) {
	const { guide, half: half_glass = HALF, through = 1 } = shown
	const ground = [...GROUND.slice(0, 3), through]
	const band = [...BAND.slice(0, 3), through]
	const far = guide === undefined ? "" : guide.do === "arrived" && guide.metres < 15 ? translate("Stop Here") : metres_words(guide.metres)
	const after = guide?.then === undefined ? 0 : 26
	const far_letters = /^[0-9. km]+$/.test(far) ? far.split("").map((letter) => letter === " " ? "\u00a0" : letter) : [far]
	const letters = ["m", "k", "\u00a0", ...far_letters]
	keep_words(instruments, letters)
	const far_wide = words_wide(instruments, far_letters, 26)
	const next_street = guide === undefined || guide.street === "" ? "" : fitting(instruments, guide.street, 17, half_glass[0] * 2 - 54 - after)
	const here = shown.street === "" ? "" : fitting(instruments, shown.street, 15, half_glass[0] * 2 - 16)
	keep_words(instruments, [...letters, next_street, here].filter((word) => word !== ""))
	const marks = []
	mark(marks, BOX, [0, 0, ...half_glass], [6, 0, 0, 0], ground, [0, 0, 0])
	const top = guide === undefined ? half_glass[1] - 2 : half_glass[1] - NEXT_HIGH
	const foot = -half_glass[1] + (here === "" ? 2 : NAME_HIGH)
	const car_y = foot + CAR_UP
	const [low, high] = [[3.5 - half_glass[0], foot], [half_glass[0] - 3.5, top]]
	const scale = SCALE + Math.min(20, Math.abs(shown.speed)) * SCALE_FASTER
	const [x, , z] = shown.place
	const way = shown.heading * Math.PI / 180
	const [cos, sin] = [Math.cos(way) / scale, Math.sin(way) / scale]
	// a line of the city, the car's way up, cut to the glass
	function city_line(from_x, from_z, to_x, to_z, half, color) {
		const [a, b, c, d] = [from_x - x, from_z - z, to_x - x, to_z - z]
		const [left, right] = [a * cos + b * sin, c * cos + d * sin]
		const [begins, ends] = [car_y + a * sin - b * cos, car_y + c * sin - d * cos]
		const beside = left < low[0] && right < low[0] || left > high[0] && right > high[0] || begins < foot && ends < foot || begins > top && ends > top
		const seen = beside ? undefined : cut(left, begins, right, ends, low, high)
		if (seen !== undefined) {
			line_mark(marks, ...seen, half, half, color)
		} else {
			// outside the glass
		}
	}
	const half = Math.max(THINNEST, LANE_HALF / scale)
	if (shown.road !== undefined) {
		for (const lane of lanes_round(shown.road, x, z, Math.hypot(half_glass[0], top - car_y) * scale)) {
			city_line(lane.x, lane.z, lane.end_x, lane.end_z, half, through < 1 ? STREET_THROUGH : STREET)
		}
	} else {
		// no road is read yet
	}
	for (const line of shown.way ?? []) {
		for (let index = 1; index < line.length; index += 1) {
			city_line(...line[index - 1], ...line[index], Math.max(half, 1.6), WAY)
		}
	}
	head_mark(marks, 0, car_y + 11.5, 0, 1, 21, 8.6, BAND)
	head_mark(marks, 0, car_y + 8, 0, 1, 15.5, 6, WHITE)
	if (here !== "") {
		mark(marks, BOX, [0, foot - NAME_HIGH / 2, half_glass[0], NAME_HIGH / 2], [6, 0, 0, 0], band, [0, 0, 0])
		write(marks, instruments, [here], 0, foot - NAME_HIGH / 2 + 0.5, 15, shown.engine === "off" ? SMOKED : WHITE)
	} else {
		// a street without a name: the map goes down to the edge
	}
	if (guide !== undefined) {
		const middle = half_glass[1] - NEXT_HIGH / 2
		mark(marks, BOX, [0, middle, half_glass[0], NEXT_HIGH / 2], [6, 0, 0, 0], band, [0, 0, 0])
		arrow_marks(marks, guide.do, 6 - half_glass[0], middle, 34, ARROW)
		write(marks, instruments, far_letters, 48 - half_glass[0] + far_wide / 2, next_street === "" ? middle : middle + 9, 26, WHITE)
		if (next_street !== "") {
			write(marks, instruments, [next_street], 48 - half_glass[0] + words_wide(instruments, [next_street], 17) / 2, middle - 12, 17, WHITE)
		} else {
			// no name
		}
		if (after > 0) {
			arrow_marks(marks, guide.then, half_glass[0] - after, middle, 20, AFTER)
		} else {
			// time enough between the two
		}
	} else {
		// no directions
	}
	return marks
}
