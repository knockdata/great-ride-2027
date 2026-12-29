// game/drive/seat_instruments.js — the car's instruments (1223-6), drawn on their glass behind the wheel: every mark is a small
// face the shader works out at the screen's own pixels, so it is sharp at any size; the letters are pictures made once.
//
//   instruments_on_gpu()                                      the letters and the pipeline
//   instrument_marks(instruments, state, shown)               this frame's marks. shown: { turns, speed (km an hour),
//                                                             temperature, fuel (as the needles stand now, after the state) }
//   keep_words, words_wide, write, mark, line_mark, head_mark  what seat_map.js draws the screen beside the wheel with
//   row_marks(instruments, state, shown)                      where the car is seen from outside: the gear, the speed, the limit and
//                                                             the engine's turns alone, in a low row, ROW_HIGH metres high
//   marks_draw(instruments, marks, plate, view)               the draw that lays them on a plate (the model's screen or
//                                                             tablet: { middle, right, up }); view: car space to the screen
//
// The glass is measured in millimetres from its middle, x right, y up: 350 x 132.
import { buffer, buffer_close, pipeline, image_shaped, image_close, text } from "lib/ui/gpu.js"

const MARK_NUMBERS = 16
const LETTER = 0
const ARC = 1
const LINE = 2
export const BOX = 3
const TICKS = 4
const ARROW = 5
const OIL = 6
const BATTERY = 7
const THERMOMETER = 8
const PUMP = 9
const GLOW = 10
const HEAD = 11

export const WHITE = [0.93, 0.96, 1, 1]
// the ground of a Swedish sign; most other countries' are white
const SIGN_YELLOW = [0.98, 0.80, 0.10, 1]
const PALE = [0.62, 0.68, 0.74, 1]
const DIM = [0.25, 0.28, 0.32, 1]
const RED = [1, 0.20, 0.16, 1]
const GREEN = [0.20, 0.95, 0.42, 1]
const AMBER = [1, 0.66, 0.16, 1]
const BLUE = [0.32, 0.62, 1, 1]

// the dials: their middles, how large, and from where to where they go (degrees clockwise from the top). They are as large as the
// opening of the steering wheel leaves room for, so its rim covers none of them (build/scratch/1223-6/wheel/opening.py)
const DIAL_X = 99
const DIAL_Y = -14
const DIAL = 49
const SWEEP = 128
const TURNS_MOST = 7000
const TURNS_RED = 6200
const SPEED_MOST = 220
// the low row: half its breadth and height, and where the bar of the engine's turns lies in it
const ROW = [124, 35]
const ROW_BAR = 104
const ROW_BAR_Y = -23
export const ROW_HIGH = ROW[1] * 2 / 1000

// pixels of a letter's picture for a line as high as the font's size
const LETTER_PIXELS = 96
const SHEET_WIDTH = 2048

export const MARKS_SHADER = `
struct Marks {
	view: mat4x4f,
	middle: vec4f,
	right: vec4f,
	up: vec4f,
}
@group(0) @binding(0) var<uniform> marks: Marks;
@group(0) @binding(1) var letters: texture_2d<f32>;
@group(0) @binding(2) var letter_sampler: sampler;
@group(0) @binding(3) var<storage, read> rows: array<vec4f>;

struct Mark {
	@builtin(position) position: vec4f,
	// millimetres from the mark's middle
	@location(0) at: vec2f,
	@location(1) half: vec2f,
	@location(2) @interpolate(flat) row: u32,
}

@vertex fn marks_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Mark {
	let box = rows[instance * 4u];
	let corner = vec2f(select(-1.0, 1.0, index == 1u || index == 2u || index == 4u), select(-1.0, 1.0, index == 2u || index == 4u || index == 5u));
	// a little room for the soft edge
	let at = corner * (box.zw + vec2f(1.0));
	let there = box.xy + at;
	var mark: Mark;
	mark.position = marks.view * vec4f(marks.middle.xyz + (marks.right.xyz * there.x + marks.up.xyz * there.y) * 0.001, 1.0);
	mark.at = at;
	mark.half = box.zw;
	mark.row = instance;
	return mark;
}

fn line_far(at: vec2f, start: vec2f, to: vec2f) -> f32 {
	let along = to - start;
	let share = clamp(dot(at - start, along) / max(dot(along, along), 0.0001), 0.0, 1.0);
	return length(at - start - along * share);
}
fn box_far(at: vec2f, half: vec2f, round: f32) -> f32 {
	let away = abs(at) - half + vec2f(round);
	return length(max(away, vec2f(0.0))) + min(max(away.x, away.y), 0.0) - round;
}

@fragment fn marks_fragment(mark: Mark) -> @location(0) vec4f {
	let numbers = rows[mark.row * 4u + 1u];
	let color = rows[mark.row * 4u + 2u];
	let more = rows[mark.row * 4u + 3u];
	let kind = u32(more.x);
	let pixel = max(length(vec2f(length(dpdx(mark.at)), length(dpdy(mark.at)))) * 0.7071, 0.001);
	let at = mark.at;
	var far = 1000.0;
	var there = 0.0;
	// a letter; read for every mark, since a browser takes no picture's sample inside a branch
	let place = vec2f(0.5 + 0.5 * at.x / mark.half.x, 0.5 - 0.5 * at.y / mark.half.y);
	let letter = textureSample(letters, letter_sampler, mix(numbers.xy, numbers.zw, clamp(place, vec2f(0.0), vec2f(1.0)))).a;
	switch (kind) {
		case 0u: {
			let inside = step(0.0, place.x) * step(place.x, 1.0) * step(0.0, place.y) * step(place.y, 1.0);
			there = letter * inside;
		}
		case 1u: {
			// an arc: numbers: how far out, half its breadth, from which angle to which
			let turn = atan2(at.x, at.y);
			let nearest = clamp(turn, numbers.z, numbers.w);
			let on = vec2f(sin(nearest), cos(nearest)) * numbers.x;
			far = select(length(at - on), abs(length(at) - numbers.x), turn > numbers.z && turn < numbers.w) - numbers.y;
		}
		case 2u: {
			// a needle: from, to; thicker where it begins
			let share = clamp(dot(at - numbers.xy, numbers.zw - numbers.xy) / max(dot(numbers.zw - numbers.xy, numbers.zw - numbers.xy), 0.0001), 0.0, 1.0);
			far = line_far(at, numbers.xy, numbers.zw) - mix(more.y, more.z, share);
		}
		case 3u: {
			far = box_far(at, mark.half, numbers.x);
		}
		case 4u: {
			// a ring of lines: numbers: how far out, how long, from which angle to which; more: how many steps, half their breadth
			let turn = atan2(at.x, at.y);
			let step_wide = (numbers.w - numbers.z) / more.y;
			let nearest = numbers.z + clamp(round((turn - numbers.z) / step_wide), 0.0, more.y) * step_wide;
			let way = vec2f(sin(nearest), cos(nearest));
			far = line_far(at, way * numbers.x, way * (numbers.x - numbers.y)) - more.z;
		}
		case 5u: {
			// an arrow to the right, or (numbers.x -1) to the left
			let own = vec2f(at.x * numbers.x, abs(at.y)) / mark.half;
			let head = max(own.x - 1.0, max(-own.x + 0.05, (own.x + own.y - 1.0) * 0.7071));
			let shaft = max(abs(own.x + 0.42) - 0.50, own.y - 0.42);
			far = min(head, shaft) * mark.half.x;
		}
		case 6u: {
			// a can of oil with its spout and a drop
			let own = at / mark.half.y;
			let can = box_far(own - vec2f(-0.25, -0.25), vec2f(0.62, 0.36), 0.08);
			let spout = line_far(own, vec2f(0.35, -0.30), vec2f(1.05, 0.30)) - 0.10;
			let grip = abs(length(own - vec2f(-0.98, -0.15)) - 0.20) - 0.07;
			let lid = box_far(own - vec2f(-0.25, 0.26), vec2f(0.26, 0.07), 0.03);
			let fallen = length((own - vec2f(1.18, -0.22)) * vec2f(1.0, 0.75)) - 0.13;
			far = min(min(min(can, spout), min(grip, lid)), fallen) * mark.half.y;
		}
		case 7u: {
			// a battery: its case, two poles, minus and plus
			let own = at / mark.half.y;
			let case_line = abs(box_far(own - vec2f(0.0, -0.10), vec2f(1.10, 0.70), 0.08)) - 0.08;
			let poles = box_far(vec2f(abs(own.x) - 0.62, own.y - 0.76), vec2f(0.20, 0.12), 0.02);
			let minus = box_far(own - vec2f(-0.52, -0.08), vec2f(0.24, 0.07), 0.01);
			let plus = min(box_far(own - vec2f(0.52, -0.08), vec2f(0.24, 0.07), 0.01), box_far(own - vec2f(0.52, -0.08), vec2f(0.07, 0.24), 0.01));
			far = min(min(case_line, poles), min(minus, plus)) * mark.half.y;
		}
		case 8u: {
			// a thermometer in water
			let own = at / mark.half.y;
			let glass = min(box_far(own - vec2f(0.0, 0.30), vec2f(0.12, 0.66), 0.12), length(own - vec2f(0.0, -0.36)) - 0.26);
			let marks_beside = min(box_far(own - vec2f(0.36, 0.70), vec2f(0.20, 0.06), 0.02), min(box_far(own - vec2f(0.36, 0.40), vec2f(0.20, 0.06), 0.02), box_far(own - vec2f(0.36, 0.10), vec2f(0.20, 0.06), 0.02)));
			let water = abs(own.y + 0.80 + 0.07 * sin(own.x * 7.0)) - 0.06;
			far = min(min(glass, marks_beside), max(water, abs(own.x) - 0.9)) * mark.half.y;
		}
		case 9u: {
			// a petrol pump
			let own = at / mark.half.y;
			let body = max(box_far(own - vec2f(-0.22, 0.0), vec2f(0.50, 0.90), 0.08), -box_far(own - vec2f(-0.22, 0.42), vec2f(0.32, 0.26), 0.04));
			let foot = box_far(own - vec2f(-0.22, -0.90), vec2f(0.66, 0.10), 0.02);
			let hose = min(line_far(own, vec2f(0.28, -0.20), vec2f(0.52, -0.20)), min(line_far(own, vec2f(0.52, -0.20), vec2f(0.56, -0.62)), min(line_far(own, vec2f(0.56, -0.62), vec2f(0.74, -0.55)), min(line_far(own, vec2f(0.74, -0.55), vec2f(0.72, 0.40)), line_far(own, vec2f(0.72, 0.40), vec2f(0.44, 0.78)))))) - 0.07;
			far = min(min(body, foot), hose) * mark.half.y;
		}
		case 10u: {
			// a soft light: brightest in its middle
			let away = clamp(1.0 - length(at / mark.half), 0.0, 1.0);
			there = away * away;
		}
		case 11u: {
			// an arrow's head: numbers: where it points, how long, half its breadth
			let along = dot(at, numbers.xy);
			let across = abs(at.x * numbers.y - at.y * numbers.x);
			far = max(-along - numbers.z * 0.5, ((along - numbers.z * 0.5) * numbers.w + across * numbers.z) / length(numbers.zw));
		}
		default: {
		}
	}
	if (kind != 0u && kind != 10u) {
		there = clamp(0.5 - far / pixel, 0.0, 1.0);
	}
	let alpha = there * color.a;
	return vec4f(color.rgb * alpha, alpha);
}
`

// every letter, number and word the glass shows, one picture each in rows on one sheet
const WORDS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "P", "R", "N", "D", "km/h", "x1000", "\u00a0km", "N", "E", "S", "W", "NE", "SE", "SW", "NW"]

// the sheet begins anew with more words than this on it
const WORDS_MOST = 90

export function instruments_on_gpu() {
	const laid_on = { blend: "premultiplied", depth_write: false }
	return { pipeline: pipeline(MARKS_SHADER, "marks_vertex", "marks_fragment", { ...laid_on, depth_test: "less-equal", depth_bias: [-20, -2] }), over: pipeline(MARKS_SHADER, "marks_vertex", "marks_fragment", { ...laid_on, depth_test: "always" }), sheet: undefined, places: new Map(), nothing: buffer(new Float32Array(4)), held: [] }
}

// the sheet with these words more on it (a street's name): made again when one is new
export function keep_words(instruments, words) {
	if (instruments.sheet === undefined || words.some((word) => instruments.places.has(word) === false)) {
		// those of a moment ago stay: the row, the dials and the map take turns within one picture
		const before = instruments.places.size + words.length > WORDS_MOST ? [] : [...instruments.places.keys()]
		const wanted = [...WORDS, ...before, ...words].filter((word, index, all) => all.indexOf(word) === index)
		const pictures = wanted.map((word) => ({ word, picture: text(word, { size: LETTER_PIXELS, weight: 600, color: "#ffffff", scale: 1 }) }))
		let across = 2
		let down = 2
		let row_high = 0
		instruments.places.clear()
		for (const { word, picture } of pictures) {
			if (across + picture.width + 2 > SHEET_WIDTH) {
				across = 2
				down += row_high + 4
				row_high = 0
			} else {
				// the row still has room
			}
			instruments.places.set(word, { x: across, y: down, width: picture.width, height: picture.height, ascent: picture.ascent, picture })
			across += picture.width + 4
			row_high = Math.max(row_high, picture.height)
		}
		const height = down + row_high + 2
		const pixels = new Uint8Array(SHEET_WIDTH * height * 4)
		for (const place of instruments.places.values()) {
			for (let row = 0; row < place.height; row += 1) {
				const wide = Math.min(place.width, SHEET_WIDTH - place.x)
				pixels.set(place.picture.pixels.subarray(row * place.width * 4, (row * place.width + wide) * 4), ((place.y + row) * SHEET_WIDTH + place.x) * 4)
			}
			place.picture = undefined
			place.on_sheet = [place.x / SHEET_WIDTH, place.y / height, (place.x + place.width) / SHEET_WIDTH, (place.y + place.height) / height]
		}
		const before_this = instruments.sheet
		if (before_this !== undefined) {
			// this picture's first marks are still drawn from it
			setTimeout(() => image_close(before_this), 0)
		} else {
			// the first
		}
		instruments.sheet = image_shaped(pixels, { width: SHEET_WIDTH, height, mipmaps: true, filter: "trilinear", wrap_u: "clamp", wrap_v: "clamp" })
	} else {
		// all of them are on it
	}
}

// a line between two places, half so thick where it begins and where it ends
export function line_mark(marks, from_x, from_y, to_x, to_y, half_from, half_to, color) {
	const [x, y] = [(from_x + to_x) / 2, (from_y + to_y) / 2]
	const room = Math.max(half_from, half_to)
	mark(marks, LINE, [x, y, Math.abs(to_x - from_x) / 2 + room, Math.abs(to_y - from_y) / 2 + room], [from_x - x, from_y - y, to_x - x, to_y - y], color, [half_from, half_to, 0])
}

// a triangle whose tip is at a place and points along a way (its sine and cosine, y up)
export function head_mark(marks, tip_x, tip_y, way_x, way_y, long, half, color) {
	const room = Math.hypot(long / 2, half)
	mark(marks, HEAD, [tip_x - way_x * long / 2, tip_y - way_y * long / 2, room, room], [way_x, way_y, long, half], color, [0, 0, 0])
}

export function mark(marks, kind, box, numbers, color, more) {
	for (const value of box) {
		marks.push(value)
	}
	for (const value of numbers) {
		marks.push(value)
	}
	for (const value of color) {
		marks.push(value)
	}
	marks.push(kind)
	for (const value of more) {
		marks.push(value)
	}
}

// how wide a line of words is, high as the font's size
export function words_wide(instruments, words, high) {
	return words.reduce((sum, word) => sum + advance_of(instruments, word), 0) * high / LETTER_PIXELS
}

// how far the next word stands: a picture has a pixel of room round it
function advance_of(instruments, word) {
	return (instruments.places.get(word)?.width ?? 0) - 2
}

// words side by side, their middle at x, the middle of a capital's height at y; high: the font's size
export function write(marks, instruments, words, x, y, high, color) {
	const scale = high / LETTER_PIXELS
	let left = x - words_wide(instruments, words, high) / 2
	for (const word of words) {
		const place = instruments.places.get(word)
		if (place !== undefined) {
			const wide = place.width * scale
			// a capital is 0.71 of the size high, standing on the line
			const middle = y - 0.355 * high + (place.ascent - place.height / 2) * scale
			mark(marks, LETTER, [left + wide / 2 - scale, middle, wide / 2, place.height * scale / 2], place.on_sheet, color, [0, 0, 0])
			left += advance_of(instruments, word) * scale
		} else {
			// no picture of it
		}
	}
}

function digits(value) {
	return String(value).split("")
}

function angle_at(share) {
	return (-SWEEP + 2 * SWEEP * Math.max(0, Math.min(1, share))) * Math.PI / 180
}

function on_dial(x, share, far) {
	const angle = angle_at(share)
	return [x + Math.sin(angle) * far, DIAL_Y + Math.cos(angle) * far]
}

// a dial: its ring, its lines, its numbers, how far it stands
function dial(marks, instruments, x, options) {
	const { share, labels, steps, small_steps, red_from, bright } = options
	const box = [x, DIAL_Y, DIAL + 3, DIAL + 3]
	const whole = [angle_at(0), angle_at(1)]
	mark(marks, ARC, box, [DIAL, 0.55, ...whole], [0.36, 0.42, 0.48, 1], [0, 0, 0])
	// what is reached glows behind the needle
	mark(marks, ARC, box, [DIAL - 4.2, 3.4, angle_at(0), angle_at(share)], [0.10, 0.36, 0.58, 0.55 * bright], [0, 0, 0])
	if (red_from !== undefined) {
		mark(marks, ARC, box, [DIAL - 1.6, 1.6, angle_at(red_from), angle_at(1)], RED, [0, 0, 0])
	} else {
		// nothing to warn of
	}
	mark(marks, TICKS, box, [DIAL - 0.8, 3.4, ...whole], PALE, [small_steps, 0.32, 0])
	mark(marks, TICKS, box, [DIAL - 0.8, 6.6, ...whole], WHITE, [steps, 0.62, 0])
	for (const { words, at, high } of labels) {
		// a long number at the side stands further in, clear of the lines
		const [label_x, label_y] = on_dial(x, at, DIAL - 11.5 - 2 * words.length * Math.abs(Math.sin(angle_at(at))))
		write(marks, instruments, words, label_x, label_y, high, WHITE)
	}
	const angle = angle_at(share)
	const way = [Math.sin(angle), Math.cos(angle)]
	mark(marks, LINE, box, [way[0] * 24, way[1] * 24, way[0] * (DIAL - 1.5), way[1] * (DIAL - 1.5)], [1, 0.34, 0.20, 1], [1.5, 0.7, 0])
}

// a small gauge: a bar that fills, its picture before it
function small_gauge(marks, x, y, share, kind, color, bright) {
	mark(marks, kind, [x - 20, y, 4.5, 4.5], [0, 0, 0, 0], color, [0, 0, 0])
	mark(marks, BOX, [x + 5, y, 17, 1.9], [1.9, 0, 0, 0], DIM, [0, 0, 0])
	const long = Math.max(1.9, 17 * Math.max(0, Math.min(1, share)))
	mark(marks, BOX, [x + 5 - 17 + long, y, long, 1.9], [1.9, 0, 0, 0], [color[0], color[1], color[2], bright], [0, 0, 0])
}

// a pedal's bar: it fills from its foot
function pedal_bar(marks, x, share, color) {
	const half = 25
	mark(marks, BOX, [x, -2, 2.6, half], [2.6, 0, 0, 0], DIM, [0, 0, 0])
	if (share > 0.01) {
		const high = Math.max(2.6, half * Math.min(1, share))
		mark(marks, BOX, [x, -2 - half + high, 2.6, high], [2.6, 0, 0, 0], color, [0, 0, 0])
	} else {
		// not pressed
	}
}

export function instrument_marks(instruments, state, shown) {
	keep_words(instruments, [])
	const marks = []
	const running = state.engine === "running"
	const bright = state.engine === "off" ? 0.45 : 1
	mark(marks, GLOW, [-DIAL_X, DIAL_Y, DIAL + 5, DIAL + 5], [0, 0, 0, 0], [0.03, 0.06, 0.09, 1], [0, 0, 0])
	mark(marks, GLOW, [DIAL_X, DIAL_Y, DIAL + 5, DIAL + 5], [0, 0, 0, 0], [0.03, 0.06, 0.09, 1], [0, 0, 0])
	// the engine's turns, with the gear in the dial's middle
	dial(marks, instruments, -DIAL_X, { share: shown.turns / TURNS_MOST, steps: 7, small_steps: 35, red_from: TURNS_RED / TURNS_MOST, bright, labels: [0, 1, 2, 3, 4, 5, 6, 7].map((number) => ({ words: digits(number), at: number / 7, high: 13 })) })
	write(marks, instruments, gear_words(state), -DIAL_X, DIAL_Y + 3, 26, WHITE)
	write(marks, instruments, ["x1000"], -DIAL_X, DIAL_Y - 15, 7.5, PALE)
	// the speed, with the street's limit in the dial's middle
	dial(marks, instruments, DIAL_X, { share: shown.speed / SPEED_MOST, steps: 11, small_steps: 44, red_from: undefined, bright, labels: [20, 60, 100, 140, 180, 220].map((number) => ({ words: digits(number), at: number / SPEED_MOST, high: 12 })) })
	limit_sign(marks, instruments, state, DIAL_X, DIAL_Y + 1)
	// the middle: the speed in numbers, the pedals beside it, the arrows over it
	write(marks, instruments, digits(Math.round(Math.abs(state.speed) * 3.6)), 0, 13, 45, WHITE)
	write(marks, instruments, ["km/h"], 0, -13, 12, PALE)
	pedal_bar(marks, -44, state.brake, RED)
	pedal_bar(marks, 44, state.gas, GREEN)
	arrows(marks, state, 31, 51)
	if (running) {
		const trip = Math.floor(state.trip / 100)
		write(marks, instruments, [...digits(Math.floor(trip / 10)), ".", String(trip % 10), "\u00a0km"], 0, -33, 11.5, WHITE)
	} else {
		// until the engine runs, no oil is pressed and the battery is not filled
		mark(marks, OIL, [-13, -33, 11, 7], [0, 0, 0, 0], RED, [0, 0, 0])
		mark(marks, BATTERY, [13, -33, 9, 7], [0, 0, 0, 0], RED, [0, 0, 0])
	}
	// the coolant from 50 to 130 degrees, blue while it is cold, red when it boils; the petrol, amber when it is nearly gone
	const heat = shown.temperature < 60 ? BLUE : shown.temperature > 112 ? RED : WHITE
	small_gauge(marks, -DIAL_X + 5, -55, (shown.temperature - 40) / 90, THERMOMETER, heat, bright)
	small_gauge(marks, DIAL_X + 5, -55, shown.fuel, PUMP, state.fuel < 0.12 ? AMBER : WHITE, bright)
	return marks
}

// the street's limit on its sign
function limit_sign(marks, instruments, state, x, y) {
	if (state.limit > 0) {
		mark(marks, BOX, [x, y, 16.5, 16.5], [16.5, 0, 0, 0], state.country === "China" ? WHITE : SIGN_YELLOW, [0, 0, 0])
		mark(marks, ARC, [x, y, 18, 18], [15.3, 1.9, -3.2, 3.2], [0.86, 0.08, 0.10, 1], [0, 0, 0])
		write(marks, instruments, digits(state.limit), x, y, 17, [0.04, 0.04, 0.05, 1])
	} else {
		// no limit known here
	}
}

// the gear as it is read: D with the gear it is in
function gear_words(state) {
	return state.gear === "D" && state.engine === "running" ? ["D", String(state.gear_number)] : [state.gear]
}

// the indicators' arrows, green while they are lit
function arrows(marks, state, x, y) {
	const lit = state.signal_lit === true
	mark(marks, ARROW, [-x, y, 9.5, 8], [-1, 0, 0, 0], lit && state.signal < 0 ? GREEN : [0.10, 0.17, 0.13, 1], [0, 0, 0])
	mark(marks, ARROW, [x, y, 9.5, 8], [1, 0, 0, 0], lit && state.signal > 0 ? GREEN : [0.10, 0.17, 0.13, 1], [0, 0, 0])
}

export function row_marks(instruments, state, shown) {
	keep_words(instruments, [])
	const marks = []
	const thousand = 2 * ROW_BAR * 1000 / TURNS_MOST
	const reached = Math.max(0, Math.min(1, shown.turns / TURNS_MOST)) * ROW_BAR
	const red = (1 - TURNS_RED / TURNS_MOST) * ROW_BAR
	mark(marks, BOX, [0, 0, ...ROW], [13, 0, 0, 0], [0.012, 0.016, 0.021, 0.78], [0, 0, 0])
	write(marks, instruments, gear_words(state), -62, 9, 30, WHITE)
	write(marks, instruments, digits(Math.round(Math.abs(state.speed) * 3.6)), 0, 9, 45, WHITE)
	limit_sign(marks, instruments, state, 62, 9)
	arrows(marks, state, 101, 9)
	// the engine's turns: a bar that fills, red where they are too many, a gap at each thousand
	mark(marks, BOX, [0, ROW_BAR_Y, ROW_BAR, 3.4], [1.5, 0, 0, 0], DIM, [0, 0, 0])
	mark(marks, BOX, [ROW_BAR - red, ROW_BAR_Y, red, 3.4], [1.5, 0, 0, 0], [0.45, 0.10, 0.09, 1], [0, 0, 0])
	mark(marks, BOX, [reached - ROW_BAR, ROW_BAR_Y, reached, 3.4], [1.5, 0, 0, 0], shown.turns > TURNS_RED ? RED : WHITE, [0, 0, 0])
	for (let number = 1; number * 1000 < TURNS_MOST; number += 1) {
		mark(marks, BOX, [number * thousand - ROW_BAR, ROW_BAR_Y, 0.8, 4], [0, 0, 0, 0], [0.012, 0.016, 0.021, 1], [0, 0, 0])
	}
	return marks
}

// over: they hang before all that is drawn, not on a screen among other things
export function marks_draw(instruments, marks, plate, view, over) {
	const rows = buffer(new Float32Array(marks))
	instruments.held.push(rows)
	while (instruments.held.length > 8) {
		buffer_close(instruments.held.shift())
	}
	const uniforms = new Float32Array(28)
	uniforms.set(view, 0)
	uniforms.set(plate.middle, 16)
	uniforms.set(plate.right, 20)
	uniforms.set(plate.up, 24)
	return { pipeline: over ? instruments.over : instruments.pipeline, vertices: instruments.nothing, count: 6, instances: marks.length / MARK_NUMBERS, uniforms, images: [instruments.sheet], buffers: [rows] }
}
