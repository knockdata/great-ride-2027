// game/drive/guide_sign.js — what is next on the way (guide.js), on a small sign at the top of the road, which shows through it: an
// arrow, how far it is and the street it leads into, then a smaller arrow where another turn follows right after it.
//
//   draw_guide(canvas, box, told, alone)    told: guide_step's answer; alone: on the phone's own screen, between its two stalks, else on
//                                           a TV. Answers how far down it reaches, in points under the box's top
//   shape_of(what)                          an arrow (guide_step's do) in a grid of 24 points, y down: { main, head, faint }
//   metres_words(metres)                    how far it is, as one reads it
import { translate } from "lib/language.js"
import { width_of, glass_words } from "game/drive/words.js"

const GROUND = "rgba(8, 11, 15, 0.3)"
const ARROW = "#ffb531"
const FAINT = "#a8843f"
const AFTER = "#f1f4f6"
const WHITE = "255, 255, 255"
const RADIANS = Math.PI / 180

// points on a circle round (x, y), from one angle to another in degrees clockwise from the right
function round_points(x, y, radius, from, to) {
	const points = []
	for (let piece = 0; piece <= 20; piece += 1) {
		const angle = (from + (to - from) * piece / 20) * RADIANS
		points.push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
	}
	return points
}

// the arrows in a grid of 24 points. main: the way to go, a line from below up to the arrow's head; head: its tip and where it points,
// degrees clockwise from the right; faint: the street beside it
const ARROWS = {
	left: { main: [17, 21.5, 17, 13, ...round_points(13, 13, 4, 0, -90), 8, 9], head: [2.5, 9, 180], faint: [] },
	right: { main: [7, 21.5, 7, 13, ...round_points(11, 13, 4, 180, 270), 16, 9], head: [21.5, 9, 0], faint: [] },
	straight: { main: [12, 21.5, 12, 8], head: [12, 2, -90], faint: [] },
	leave: { main: [8.5, 21.5, 8.5, 15.5, 14, 10], head: [19.5, 4.5, -45], faint: [8.5, 15, 8.5, 3] },
	merge: { main: [17.5, 21.5, 17.5, 17.5, 10, 12, 10, 8], head: [10, 2, -90], faint: [10, 21.5, 10, 13] },
	loop: { main: [17.5, 21.5, 17.5, 9, ...round_points(12.5, 9, 5, 0, -180), 7.5, 15], head: [7.5, 21, 90], faint: [] },
}
// a head is so long and half so wide
const HEAD_LONG = 8
const HEAD_HALF = 5.6
// a roundabout's exits: the first to the right, the second straight on, the third to the left, the fourth back; further ones as the last
const EXITS = [0, 0, -90, -180, -225]

// a roundabout: its ring, the way in from below round it against the clock, the way out with its arrow; the exit's number stands in it
function roundabout_of(exit) {
	const angle = EXITS[Math.min(EXITS.length - 1, exit)]
	const [cos, sin] = [Math.cos(angle * RADIANS), Math.sin(angle * RADIANS)]
	return {
		main: [11, 22, ...round_points(11, 12, 6, 90, angle), 11 + cos * 8, 12 + sin * 8],
		head: [11 + cos * 12.5, 12 + sin * 12.5, angle],
		faint: round_points(11, 12, 6, angle, -270),
	}
}

// how far it still is, as one reads it: tens of metres, then tenths of kilometres
export function metres_words(metres) {
	return metres < 995 ? `${Math.max(10, Math.round(metres / 10) * 10)} ${translate("m")}` : `${(metres / 1000).toFixed(1)} ${translate("km")}`
}

// a street's name longer than its room is cut
function fitting(name, size, room) {
	let shown = name
	while (shown.length > 4 && width_of(shown) * size > room) {
		shown = `${shown.slice(0, -2)}…`
	}
	return shown
}

// a flag, for the drive's end
function draw_flag(canvas, placed, line_width, color) {
	canvas.path(placed([6.5, 21.5, 6.5, 3.5]), { stroke: color, line_width, cap: "round" })
	canvas.path(placed([6.5, 3, 20, 8, 6.5, 13]), { fill: color, stroke: color, line_width: line_width * 0.4, cap: "round", close: true })
}

// an arrow: its line, and its head, a full triangle whose corners are a little round
function draw_shape(canvas, shape, placed, line_width, color) {
	const [x, y, points] = shape.head
	const [ahead_x, ahead_y] = [Math.cos(points * RADIANS), Math.sin(points * RADIANS)]
	const [foot_x, foot_y] = [x - ahead_x * HEAD_LONG, y - ahead_y * HEAD_LONG]
	const triangle = [x, y, foot_x - ahead_y * HEAD_HALF, foot_y + ahead_x * HEAD_HALF, foot_x + ahead_y * HEAD_HALF, foot_y - ahead_x * HEAD_HALF]
	canvas.path(placed(shape.main), { stroke: color, line_width, cap: "round" })
	canvas.path(placed(triangle), { fill: color, stroke: color, line_width: line_width * 0.4, cap: "round", close: true })
}

export function shape_of(what) {
	const exit = what.startsWith("roundabout ") ? Number(what.slice(11)) : 0
	return exit > 0 ? roundabout_of(exit) : ARROWS[what] ?? ARROWS.straight
}

// what is to be done (guide_step's do) as an arrow, size points high, its left edge at x and its middle at y
function draw_arrow(canvas, what, x, y, size, color) {
	const exit = what.startsWith("roundabout ") ? Number(what.slice(11)) : 0
	const shape = shape_of(what)
	const scale = size / 24
	const line_width = Math.max(2, size * 0.13)
	const placed = (points) => points.map((value, index) => value * scale + (index % 2 === 0 ? x : y - size / 2))
	if (what === "arrived") {
		draw_flag(canvas, placed, line_width, color)
	} else {
		canvas.path(placed(shape.faint), { stroke: FAINT, line_width: line_width * 0.8, cap: "round" })
		draw_shape(canvas, shape, placed, line_width, color)
	}
	if (exit > 0) {
		glass_words(canvas, String(exit), x + 11 * scale, y - size / 2 + 12 * scale, { size: size * 0.32, weight: 700, align: "center" }, WHITE, 1)
	} else {
		// the arrow says it all
	}
}

export function draw_guide(canvas, box, told, alone) {
	const high = alone ? Math.max(36, box.height * 0.062) : box.height * 0.068
	const top = box.y + (alone ? 8 : box.height * 0.035)
	const icon = high * 0.78
	const gap = high * 0.28
	const large = high * 0.52
	const small = high * 0.4
	const after = told.then === undefined ? 0 : icon * 0.72
	const after_wide = after === 0 ? 0 : after + gap
	const far = told.do === "arrived" && told.metres < 15 ? translate("Stop Here") : metres_words(told.metres)
	// between the stalks the phone has less than half its width
	const far_wide = width_of(far) * large
	const street = fitting(told.street, small, box.width * (alone ? 0.42 : 0.6) - icon - gap * 4 - far_wide - after_wide)
	const wide = gap + icon + gap + far_wide + (street === "" ? 0 : gap + width_of(street) * small) + after_wide + gap
	const left = box.x + (box.width - wide) / 2
	const middle = top + high / 2
	canvas.rect(left, top, wide, high, { fill: GROUND, radius: 10 })
	draw_arrow(canvas, told.do, left + gap, middle, icon, ARROW)
	glass_words(canvas, far, left + gap * 2 + icon, middle, { size: large, weight: 600, align: "left" }, WHITE, 1)
	glass_words(canvas, street, left + gap * 3 + icon + far_wide, middle, { size: small, weight: 600, align: "left" }, WHITE, 0.95)
	if (after > 0) {
		draw_arrow(canvas, told.then, left + wide - gap - after, middle, after, AFTER)
	} else {
		// time enough between the two
	}
	return top - box.y + high
}
