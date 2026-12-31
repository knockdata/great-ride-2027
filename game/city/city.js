// game/city/city.js — the city a bird flies through (1223-5) and a car drives through (1223-6): read from the files
// city/export_game.py writes, put on the GPU and drawn with city_shader.js. A piece of the city that comes in one file is a
// city; a world holds the cities that are there now and draws them in one pass.
//
//   stand(city, rows)           more of the city's own models stood somewhere: rows [{ part (its name), place, turn, size: [wide,
//                               high, deep], colours: [[red, green, blue] × 4] }]; give_back(stood) frees them
//   movers_missing(world, parts)    those of these models that no pack there now has
//   models_of(city, words)      the models whose names begin so, each { part, size, colours } as one stands in the city
//   light_at(city, place)       how much light is in the air there (a city's, or a world's), for the exposure
//   exposure_at(light)          what the eye settles at in that much light
//
//   make_world(cities, detail)   a world of these cities (world.js reads and lets go of them while one drives), drawn as finely as
//                               detail says (detail.js); set_detail(world, detail): as a lower one from now on
//                               world.beside_road (undefined: no road): asked (x, z) of each tree of a city that comes, whether it stands
//                               beside one; there its leaves begin world.leaves_from metres over its foot (0: as it grew).
//                               world.fine_reach: how many times as far as FINE_TIMES says a model is drawn fine; world.fine_ahead: how
//                               many seconds before the eye is there, at the speed it has
//   city_of(unpacked)           a city, from what world.js has read and unpacked of its pack
//   join_world(world, city), leave_world(world, city)    a city added, or taken out and its memory on the GPU given back
//   ready_city(world, city)     one small step of putting a city on the GPU, before it joins: false once nothing is left;
//                               give_up_city(city): what these steps put there taken back
//   prepare_world(world)        its programs begin to be compiled, while its packs are fetched; what they draw is left out until then
//   add_plants(world, name, plants)    the plants' picture { pixels, side } that packs name as "leaves_name" and do not hold
//   has_plants(world, name)     whether it is there; plants_taken(world): the pixels the GPU has copied, for the caller to give back
//   see_world(world, seen)      the draws of a frame of all its cities, the sky with them. seen: { eye, forward, up, right (each [x, y, z]), field (the
//                               vertical angle), aspect, middle (where the near shadows are), exposure, time, near (the nearest
//                               drawn, 0.5 m), pieces, stood (what stand() answered) }, and
//       as        "mirror" (or any name that begins so, "mirror left"): a car's mirror. A small picture of its own, already left
//                 for right as a mirror shows it: few models, windows flat past 20 metres, nothing past 300, no shadow map drawn
//                 (the last main picture's is read), so the main picture is drawn first in a frame, or the frame before
//
// seen.movers: what drives through the city, moved every frame: [{ part (the name of one of the city's own models, "traffic estate"),
//                 place, heading (degrees clockwise from north), nose (degrees up), colours ([[red, green, blue] × 4], the body's
//                 first), lamps: { brake, signal (-1 left, 0, 1 right: lit now), front }, number (its own) }]. One draw for each kind and
//                 city it is lit in, one buffer a frame; lit as the city is, in the near shadow map and in the mirrors, a soft shade
//                 under each. rolled: how far its wheels have turned, radians, where the model's can (the driver's own car), in the
//                 fourth colour's place. The model is taken from the first pack that has it: with none it is not drawn (movers_missing says which)
//                 One who walks (a model whose name begins with "person walk") has walk too: { phase (pairs of steps walked so far,
//                 any number: its limbs swing by it), shown (0 stands as the model does, 1 walks), size (1: 1.75 metres tall) }
// seen.lamps: lenses over the city's own dark or lit ones, a traffic light's: [{ place, way (where it looks), radius, colour (0 to 1,
//                 light), strength (0 a dark lens) }]
//
// A pack's record may say "pictured" (1227-10, tools/city/mend/pictured_island.py): buildings that are a few large faces with a picture, their
// detail in layers laid on them, each seen so many metres (pictured_draws). The far pack has the same names with their first layer
// alone, drawn where no other pack brings them. A part may say "beyond": its model from TREE_NEAR metres on, for the trees that say so.
// "distant": a tree's model of a few hundred triangles, from TREE_DISTANT metres on, or from
// "distant_from" metres on, and then it is seen as far as anything: the far city's own trees.
//
// PIECES: what the caller has of its own there, a car's body, a coin: seen.pieces [{ kind, vertices, indices, count, model (its own
// corners to the world, 16 numbers), shown (0 to 1), shine (0 to 1), coat, inside, air, casts, mix, second, images }]. kind:
//   "piece"    ten numbers a corner: x y z, the normal, the colour (0 to 1, as on a screen), the material (its number in
//              city_shader.js MATERIALS: 0 paint, 9 iron, 16 cloth, 17 a lamp …), lit as the city is, and throwing its shadow
//   "glass"    the same ten, see-through: the colour is what comes through it (1 1 1 clear), and it mirrors sky and street the more
//              the flatter it is looked at. Drawn after everything solid, in the order given: the farthest first
//   "picture"  the same ten, but the colour's red and green say where on images[0] a corner lies (0 to 1, from its top left): shown
//              as it is, not lit. A mirror's target (texture(target)), an instrument
//   "blot"     a soft shadow laid on the ground: the colour's red is 1 in its middle, 0 at its edge (make_blot)
// A car: the body and the wheels are pieces with their model. What stands within two metres of the eye (the dashboard, the wheel,
// the posts, the bonnet seen from the seat, the windscreen's glass) says inside: true: it is drawn in a depth of its own, in front of
// the whole city and from 5 cm on, so seen.near stays 0.5 and streets do not flicker. air: how much of the light in the air
// reaches it (a cabin about 0.35, the windscreen's glass from inside 0.15; left out 1). coat: 1 for a car's lacquer, which mirrors sky
// and street over the paint. casts: false throws no shadow (many small things in the cabin; one plain roof piece
// that casts is enough to shade them). A blot under the car and one under each wheel sets it on the ground, also without sun.
//
// World: metres, x east, y up over the sea, z south of the well on Stortorget. What stands far away is drawn simpler: a
// window beyond DETAILED metres is one flat picture in its hole or on its wall (a pane), a surround beyond NEAR and a letter beyond
// LETTER is not drawn; in a world a letter is seen as far as it can be read (LETTER_TIMES its height). Which is which is chosen
// anew once the eye moved CHOOSE_METRES or turned CHOOSE_TURN; in a world a little a frame, and what is about to change fades from
// one into the other.
import { buffer, buffer_close, target, target_close, pipeline, pass, image_shaped, image_close } from "lib/ui/gpu.js"
import { camera, identity } from "lib/ui/matrix.js"
import { FULL } from "game/city/detail.js"
import { FACES_SHADER, PICTURED_SHADER, PARTS_SHADER, GOODS_SHADER, PANES_SHADER, PIECES_SHADER, PICTURE_SHADER, SKY_SHADER, UNDER_SHADER, FACES_CASTER, PARTS_CASTER, PANES_CASTER, PIECES_CASTER, MOVERS_SHADER, MOVERS_CASTER, UNDER_MOVERS_SHADER, WALKERS_SHADER, WALKERS_CASTER, UNDER_WALKERS_SHADER, LAMPS_SHADER } from "game/city/city_shader.js"

// how far each kind is drawn, metres: a window's model, small things, letters, goods behind a shop's glass (city_shader.js
// SHOWN_TO), what is always drawn, the third level of a square's faces and the second (city_pack.js
// levels_of; from there on what is left out is narrower than a pixel and a half), and anything at all
// fine: whether models that have a form for afar are drawn fine near by (forms_of)
// alone: one pack by itself, drawn in the order it always was; mirror: a car's mirror
const MAIN = { detailed: 55, near: 110, letter: 45, inside: 34, always: 600, close: 75, medium: 150, sight: Infinity, fades: false, scanned: Infinity, fine: 1, alone: true, mirror: false }
const DRIVEN = { ...MAIN, fades: true, scanned: 12000, alone: false }
const MIRROR = { detailed: 20, near: 60, letter: 0, inside: 0, always: 300, close: 0, medium: 40, sight: 300, fades: false, scanned: 4000, fine: 0, alone: false, mirror: true }

// the same with what a world's detail leaves of it (detail.js)
function lessened(kind, detail) {
	return {
		...kind, detailed: kind.detailed * detail.windows, near: kind.near * detail.things, letter: kind.letter * detail.things, inside: kind.inside * detail.goods,
		always: kind.always * detail.plants, close: kind.close * detail.close, medium: kind.medium * detail.medium, fine: kind.fine * detail.fine, trees: kind.fine * detail.trees, things: detail.things,
	}
}

const CHOOSE_METRES = 3
const LOOK_METRES = 24
// the cosine of three degrees
const CHOOSE_TURN = 0.9986
// while a choice is made over some frames the eye goes on: this much farther than it shows is chosen, and this much wider
const SPARE_METRES = 5
const SPARE_TURN = 0.35
// moved or turned this far between two frames, the choice is made at once
const JUMP_METRES = 9
const JUMP_TURN = 0.94
// what changes its look fades over this share of its distance
const FADE = 0.12
// a thing standing by itself (a car, a lamp post) is seen this many times its size away, at most SEEN_MOST metres
const SEEN_TIMES = 55
const SEEN_MOST = 260
// the models whose names begin so are the road's signs: plates, posts and boards with names. All are seen as far as anything is: by
// its size a plate would go at 110 metres and leave its post standing bare
const READ_AFAR = "road "
// a model whose record names another as its "afar" is drawn itself this many times its size away, at least FINE_LEAST metres and at
// most FINE_MOST; from there on the other stands for it (city/polished.py)
const FINE_TIMES = 10
const FINE_LEAST = 26
const FINE_MOST = 70
// a tree's corners are shares of its size (the size comes with each one that stands): all trees alike
const FINE_LEAFY = 45
// a tree that has cards of its own among its pack's pictured things (it says so in a byte of its second colour that no colour uses): from
// TREE_NEAR metres on it is those cards with its part's "beyond" model (a hedge has none) round them, from TREE_FAR on its cards alone. Told
// for MAIN's always
const TREE_NEAR = 75
const TREE_FAR = 500
// how far a tree is seen that says "distant_from", metres: farther than any of a city's stands
const FARTHEST = 20000
const TREE_DISTANT = 160
// a letter in a world so many times its height, at least LETTER_LEAST metres and at most SEEN_MOST (city_shader.js faded). One of
// LETTER_LARGE metres or more is on a board (over a road, over a shop): it is seen as far as the board, which would hang there empty
const LETTER_TIMES = 220
const LETTER_LEAST = 30
const LETTER_LARGE = 0.29
// Midsummer's day at three in the afternoon: 47 degrees high, in the south-west, along the lanes that lead down from the
// ridge, so one side of each street is lit and the other glows with what it sends back
export const SUN = sun_way(47 * Math.PI / 180, 227 * Math.PI / 180)
const SUN_LIGHT = [4.6, 4.2, 3.6]
const SKY_LIGHT = [0.80, 0.96, 1.25]
const HAZE = 0.00035
// the shadow map round the bird: metres either side of its middle
const NEAR_HALF = 36
// metres from the middle of a city to its end: the old town's middle is the well
const CITY = 640
// how far towards the sun something may stand that still throws its shadow in, and how far under the middle the ground goes
const BEHIND = 170
const BELOW = 90
const FRAME_FLOATS = 108
// where in the frame the first number of a draw is, and a piece's own numbers are
const FIRST_AT = 63
const SHOWN_AT = 51
const MODEL_AT = 80
const PIECE_AT = 96
const FADE_AT = 104
const FACE_CORNER_BYTES = 20
const STILL = identity()
const TRIANGLE_BYTES = 12
const PART_CORNER_BYTES = 40
const PART_CORNER_NUMBERS = 10
const PLACED_NUMBERS = 10
// a placed thing's sizes are kept as so many a metre
const SIZES_A_METRE = 2000
// a square's side, and how many squares there are from one end of a row to the other in a square's number
const SQUARE = 64
const ROW = 65536
// what a part's look says a shop window is (export_game.py look_of)
const SHOP = 3
// how a pane is drawn, for each part (city_shader.js PANES_SHADER)
const LOOK_NUMBERS = 8
// Linux draws no more in one pass (platform/linux/gpu_vulkan.c POOL_SETS). Valhallavägen wants 938, seen from the driver's seat
const MOST_DRAWS = 1536
// the depth of what is inside the car: all of it before what is outside
const INSIDE_NEAR = 0.05
const INSIDE_FAR = 12
// what drives fades away here, metres: it comes and goes beyond
const MOVERS_FADE_FROM = 200
const MOVERS_FADE_TO = 218
const LAMP_NUMBERS = 12
// the models whose limbs swing as they go (city_shader.js WALKERS), and the shade under one: wide and long, metres
const WALKS = "person walk"
const WALKER_SHADE = [0.66, 0.5]
// those of them that sit on a bicycle, and its shade
const RIDES = "person walk cycle"
const RIDER_SHADE = [0.55, 1.7]
// the paint of the vehicles' lamps, as part_corners holds it (city/traffic_vehicles.py HEAD_LAMP, TAIL_LAMP)
const HEAD_PAINT = 0xe0ded9
const TAIL_PAINT = 0x0d1084
const BRAKE_LIGHT = [1, 0.05, 0.02]
const SIGNAL_LIGHT = [1, 0.42, 0.03]
const FRONT_LIGHT = [1, 0.95, 0.84]
// a dot of a city's own shadow map is never finer, metres: a building that is a pack of its own needs only a small one
const FAR_TEXEL = 0.25
// bytes put on the GPU in one step at most, about
const STEP_BYTES = 3000000
// and triangles sorted in one
const STEP_TRIANGLES = 12000

// the way towards a sun this high over the horizon, in this direction clockwise from north (both radians)
function sun_way(height, direction) {
	return [Math.sin(direction) * Math.cos(height), Math.sin(height), -Math.cos(direction) * Math.cos(height)]
}

function dot(left, right) {
	return left[0] * right[0] + left[1] * right[1] + left[2] * right[2]
}

function cross(left, right) {
	return [left[1] * right[2] - left[2] * right[1], left[2] * right[0] - left[0] * right[2], left[0] * right[1] - left[1] * right[0]]
}

function normalized(vector) {
	const length = Math.hypot(vector[0], vector[1], vector[2])
	return [vector[0] / length, vector[1] / length, vector[2] / length]
}

function mixed(one, other, share) {
	return one.map((value, index) => value + (other[index] - value) * share)
}

// ---------------------------------------------------------------------------
// A city read
// ---------------------------------------------------------------------------

const CLAMPED = { wrap_u: "clamp", wrap_v: "clamp" }

// a picture on the GPU
function picture_image({ pixels, width, height }, mipmaps) {
	return image_shaped(pixels, { ...CLAMPED, width, height, mipmaps })
}

// a city from what a pack holds (city_pack.js), its light read (read_light)
export function city_of(unpacked) {
	const { record, squares, parts, placed, light, leaves, pictured } = unpacked
	const numbers = new Uint32Array(placed.buffer, placed.byteOffset, placed.byteLength / 4)
	const places = new Float32Array(placed.buffer, placed.byteOffset, placed.byteLength / 4)
	return { record, squares, pictured: pictured ?? [], parts, placed, leaves, numbers, places, light, lamps: undefined, gpu: undefined, making: undefined, stands_for: squares_stood_for(record, places), plain: { squares: new Set(), numbers: new Set() }, cells: undefined, reaches: undefined, seen_to: undefined, forms: undefined }
}

// the number of the square a place lies in
function square_number(x, z) {
	return (Math.floor(x / SQUARE) + ROW / 2) * ROW + Math.floor(z / SQUARE) + ROW / 2
}

// the squares where a city has houses of its own, so a simpler city leaves them out: its record says so, or they are those with
// windows in them
function squares_stood_for(record, places) {
	const found = new Set()
	if (record.stands_for !== undefined) {
		for (const [column, row] of record.stands_for) {
			found.add((column + ROW / 2) * ROW + row + ROW / 2)
		}
	} else {
		for (const { pane } of record.squares) {
			if (pane !== undefined) {
				for (let number = pane[0]; number < pane[0] + pane[1]; number += 1) {
					found.add(square_number(places[number * PLACED_NUMBERS], places[number * PLACED_NUMBERS + 2]))
				}
			} else {
				// no windows
			}
		}
	}
	return found
}

// how far each of a city's parts is seen in a world: a thing of one size as far as it is large, all else as see_city shows it
function reaches_of(city, detail) {
	const { record, parts, numbers } = city
	const corners = new Float32Array(parts.buffer, parts.byteOffset, record.part_corners * PART_CORNER_NUMBERS)
	const triangles = new Uint32Array(parts.buffer, parts.byteOffset + record.part_triangles_from, (parts.byteLength - record.part_triangles_from) / 4)
	const one_size = record.parts.map(() => false)
	for (let number = 0; number < record.placed; number += 1) {
		const at = number * PLACED_NUMBERS
		if (numbers[at + 4] === 131074000 && (numbers[at + 5] & 65535) === 2000) {
			one_size[numbers[at + 5] >>> 16] = true
		} else {
			// as large as it is placed
		}
	}
	const reaches = record.parts.map(function reach_of(part, number) {
		let reach = MAIN.near * detail.things
		if (part.name.startsWith(READ_AFAR)) {
			reach = SEEN_MOST * detail.things
		} else if (one_size[number] && part.shows === "near") {
			reach = Math.max(MAIN.near, Math.min(SEEN_MOST, extent_of(part, corners, triangles) * SEEN_TIMES)) * detail.things
		} else {
			// lies on a wall
		}
		return reach
	})
	record.parts.forEach(function reach_afar(part, number) {
		if (part.afar !== undefined) {
			reaches[part.afar] = reaches[number]
		} else {
			// it has one form
		}
	})
	return reaches
}

// how far a model of one size goes from its foot, metres: every third triangle's first corner says it well enough
function extent_of(part, corners, triangles) {
	let most = 0
	const [first, count] = part.triangles
	for (let index = first * 3; index < (first + count) * 3; index += 3) {
		const at = triangles[index] * PART_CORNER_NUMBERS
		most = Math.max(most, Math.abs(corners[at] + corners[at + 1]), corners[at + 2] + corners[at + 3] + corners[at + 4], Math.abs(corners[at + 5] + corners[at + 6]))
	}
	return most
}

function is_tree(part) {
	return part.leafy === true && part.name.startsWith("tree ")
}

// how far a detail draws a model fine, a share of its own metres
function fine_share(part, detail) {
	return is_tree(part) ? detail.trees : detail.fine
}

// the two forms of a city's models: { afar (each part's number from afar, its own where it has one form), to (how far it is drawn
// itself, metres, before the world's own numbers; 0: never, its fine form is not loaded) }
function forms_of(city, detail) {
	const { record, parts } = city
	const corners = new Float32Array(parts.buffer, parts.byteOffset, record.part_corners * PART_CORNER_NUMBERS)
	const triangles = new Uint32Array(parts.buffer, parts.byteOffset + record.part_triangles_from, (parts.byteLength - record.part_triangles_from) / 4)
	const afar = new Int32Array(record.parts.length)
	const to = new Float32Array(record.parts.length)
	record.parts.forEach(function form_of(part, number) {
		afar[number] = part.afar ?? number
		if (part.afar !== undefined && fine_share(part, detail) === 0) {
			to[number] = 0
		} else if (part.afar !== undefined) {
			to[number] = part.leafy === true ? FINE_LEAFY : Math.max(FINE_LEAST, Math.min(FINE_MOST, extent_of(part, corners, triangles) * FINE_TIMES))
		} else {
			to[number] = Infinity
		}
	})
	// what a tree that has cards is from the middle distance on; undefined where no model has such a form
	const beyond = record.parts.some((part) => part.beyond !== undefined) ? record.parts.map((part) => part.beyond ?? -1) : undefined
	const distant = record.parts.map((part) => part.distant ?? -1)
	const distant_from = record.parts.map((part) => part.distant_from ?? 0)
	return { afar, to, beyond, distant, distant_from, reaches_far: distant_from.some((metres) => metres > 0), trees: record.parts.map(is_tree) }
}

function letter_seen_to(high, detail) {
	return high >= LETTER_LARGE ? SEEN_MOST * detail.things : Math.min(SEEN_MOST, Math.max(LETTER_LEAST, high * LETTER_TIMES * detail.things))
}

// how far each placed thing is seen in a world: a letter as far as it can be read, all else as its part
function seen_to_of(city, detail) {
	const { record, numbers, reaches } = city
	const seen_to = new Float32Array(record.placed)
	const letters = record.parts.map((part) => part.shows === "letter")
	for (let number = 0; number < record.placed; number += 1) {
		const at = number * PLACED_NUMBERS
		const part = numbers[at + 5] >>> 16
		seen_to[number] = letters[part] ? letter_seen_to((numbers[at + 4] >>> 16) / SIZES_A_METRE, detail) : reaches[part]
	}
	return seen_to
}

// ---------------------------------------------------------------------------
// On the GPU
// ---------------------------------------------------------------------------

export function make_world(cities, given) {
	const detail = given ?? FULL
	const world = { detail, plain_from: undefined, plain_version: -1, beside_road: undefined, leaves_from: 0, fine_reach: 1, fine_ahead: 0, kinds: { alone: lessened(MAIN, detail), driven: lessened(DRIVEN, detail), mirror: lessened(MIRROR, detail) }, version: 0, cities: [], models: new Map(), gpu: undefined, choices: new Map(), waiting: [], hidden_from: new Map(), plants: new Map(), taken: [] }
	for (const city of cities) {
		join_world(world, city)
	}
	return world
}

// a world drawn as another detail says from now on, a lower one than before: the cities that are there keep what they brought until
// they are read again (world.js lower_world)
export function set_detail(world, detail) {
	world.detail = detail
	world.kinds = { alone: lessened(MAIN, detail), driven: lessened(DRIVEN, detail), mirror: lessened(MIRROR, detail) }
	world.version += 1
	if (world.gpu !== undefined) {
		target_close(world.gpu.near.map)
		world.gpu.near = near_of(detail)
	} else {
		// nothing drawn yet
	}
}

export function join_world(world, city) {
	world.cities.push(city)
	settle_world(world)
}

// a city taken out, its memory on the GPU given back
export function leave_world(world, city) {
	world.cities = world.cities.filter((one) => one !== city)
	world.waiting = world.waiting.filter((one) => one.map_of !== city && one.casts !== city)
	for (const choice of world.choices.values()) {
		const own = choice.of.get(city)
		if (own !== undefined) {
			buffer_close(own.numbers)
			choice.of.delete(city)
		} else {
			// never chosen from
		}
		// what is chosen now may still hold it: begun again
		choice.making = undefined
	}
	give_up_city(city)
	settle_world(world)
}

// what a city has on the GPU given back, one that is only half there too (ready_city)
export function give_up_city(city) {
	const made = city.gpu ?? city.making?.made
	if (made !== undefined) {
		const buffers = [made.part_corners, made.placed, made.looks, made.every, ...made.part_triangles.map((part) => part.triangles)]
		for (const faces of made.squares.filter((square) => square !== undefined)) {
			buffers.push(faces.corners, ...LEVELS.map((level) => faces[level]?.triangles))
		}
		for (const { layers } of made.pictured) {
			buffers.push(...layers.flatMap(({ corners, spots, triangles }) => [corners, spots, triangles]))
		}
		for (const kept of buffers.filter((one) => one !== undefined)) {
			buffer_close(kept)
		}
		// the plants' picture stays: every pack has the same
		for (const image of [made.light, made.side, ...made.pictured.flatMap(({ pictures }) => pictures)].filter((one) => one !== undefined)) {
			image_close(image)
		}
		if (made.far !== undefined) {
			target_close(made.far.map)
		} else {
			// not made yet
		}
	} else {
		// nothing there
	}
	city.gpu = undefined
	city.making = undefined
}

// a city came or went
function settle_world(world) {
	world.version += 1
	world.models = new Map()
	hide_squares(world)
}

// which cities leave out which squares: those that another city stands for and this one does not; the far city none that are so far
// away that its own plain houses show there (look_afar)
function hide_squares(world) {
	world.hidden_from = new Map()
	for (const city of world.cities) {
		const hidden = new Set()
		// a stretch's pack leaves nothing out: what of it reaches over another's squares is its own houses' windows and doors
		for (const other of world.cities.filter((one) => one !== city && city.record.stretch === undefined)) {
			for (const number of other.stands_for) {
				if (city.stands_for.has(number) === false && (city.record.far !== true || other.plain.numbers.has(number) === false)) {
					hidden.add(number)
				} else {
					// both have houses there, or it is far away
				}
			}
		}
		world.hidden_from.set(city, hidden)
		city.cut = false
	}
}

// metres from a place to the nearest of the squares that a city's square was joined of
function joined_away(square, place) {
	let least = Infinity
	for (const [column, row] of square.joined) {
		const across = Math.max(column * SQUARE - place[0], 0, place[0] - (column + 1) * SQUARE)
		const deep = Math.max(row * SQUARE - place[2], 0, place[2] - (row + 1) * SQUARE)
		least = Math.min(least, across * across + deep * deep)
	}
	return Math.sqrt(least)
}

// where a detail has only the houses near by whole (detail.js whole): the squares of the cities that lie farther away are not drawn,
// and the far city's plain houses, some hundred times lighter, stand there. Looked at again once the eye went LOOK_METRES
function look_afar(world, eye) {
	const { whole } = world.detail
	const far = world.cities.some((city) => city.record.far === true)
	if (whole !== Infinity && far && (world.plain_version !== world.version || Math.hypot(eye[0] - world.plain_from[0], eye[2] - world.plain_from[2]) > LOOK_METRES)) {
		let changed = false
		for (const city of world.cities) {
			const squares = new Set()
			const numbers = new Set()
			city.record.squares.forEach(function look_at_joined(square, index) {
				// one that is plain stays so until it is well inside again
				// a roadside's ground is never left to the far pack, whose own is hidden while the roadside is there
				if (city.record.roadside !== true && square.joined !== undefined && joined_away(square, eye) > (city.plain.squares.has(index) ? whole - LOOK_METRES : whole)) {
					squares.add(index)
					for (const [column, row] of square.joined) {
						numbers.add((column + ROW / 2) * ROW + row + ROW / 2)
					}
				} else {
					// drawn whole
				}
			})
			changed = changed || squares.size !== city.plain.squares.size || [...squares].some((index) => city.plain.squares.has(index) === false)
			city.plain = { squares, numbers }
		}
		if (changed) {
			hide_squares(world)
		} else {
			// all as it was
		}
		world.plain_from = [...eye]
		world.plain_version = world.version
	} else {
		// every house as its city has it, or looked at a moment ago
	}
}

// the shadow map round the eye. A mirror may look before the first shadows are drawn
function near_of(detail) {
	const map = target(detail.near_texels, detail.near_texels, { depth_only: true })
	pass(map, [], [0, 0, 0, 1])
	return { map, light: light_view([0, 0, 0], NEAR_HALF, detail.near_texels, BEHIND, BELOW), drawn: false }
}

// the city's programs begin to be compiled, before any of it is there
export function prepare_world(world) {
	world.gpu ??= world_on_gpu(world.detail)
	walker_pipelines(world.gpu)
}

// how what is seen is drawn. Its depth is stored the other way round, 1 at the nearest and 0 far away: a float is finest near 0, so two
// faces a millimetre apart are told from each other half a kilometre off too, where they flickered before. The shadow maps stay as usual
function nearest_shown(options) {
	return { depth_test: "greater", ...options }
}

// the first draw of every picture of a city: nothing stands anywhere yet. A picture's depth begins at 1 (gpu.h), here the nearest
const FAR_AWAY = `
struct Numbers { at: vec4f }
@group(0) @binding(0) var<uniform> numbers: Numbers;
@vertex fn away_vertex(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
	return vec4f(select(-1.0, 3.0, index == 1u), select(-1.0, 3.0, index == 2u), 0.0, 1.0);
}
@fragment fn away_fragment() -> @location(0) vec4f {
	return numbers.at;
}
`
let away

export function far_away() {
	away ??= { pipeline: pipeline(FAR_AWAY, "away_vertex", "away_fragment", { depth_test: "always", color_write: 0 }), vertices: buffer(new Float32Array(4)), count: 3, uniforms: new Float32Array(4) }
	return away
}

// the pipelines that draw what is seen
function seen_pipelines() {
	const laid_over = { blend: "premultiplied", depth_write: false }
	return {
		faces: pipeline(FACES_SHADER, "faces_vertex", "faces_fragment", nearest_shown({})),
		fading_faces: pipeline(FACES_SHADER, "faces_vertex", "fading_faces_fragment", nearest_shown({})),
		pictured: pipeline(PICTURED_SHADER, "pictured_vertex", "pictured_fragment", nearest_shown({})),
		fading_pictured: pipeline(PICTURED_SHADER, "pictured_vertex", "fading_pictured_fragment", nearest_shown({})),
		cards: pipeline(PICTURED_SHADER, "pictured_vertex", "cards_fragment", nearest_shown({})),
		parts: pipeline(PARTS_SHADER, "parts_vertex", "parts_fragment", nearest_shown({})),
		leaves: pipeline(PARTS_SHADER, "parts_vertex", "leaves_fragment", nearest_shown({})),
		goods: pipeline(GOODS_SHADER, "parts_vertex", "goods_fragment", nearest_shown({})),
		shop_glass: pipeline(GOODS_SHADER, "parts_vertex", "shop_glass_fragment", nearest_shown({ blend: "premultiplied" })),
		panes: pipeline(PANES_SHADER, "panes_vertex", "panes_fragment", nearest_shown({})),
		fading_panes: pipeline(PANES_SHADER, "panes_vertex", "fading_panes_fragment", nearest_shown({})),
		piece: pipeline(PIECES_SHADER, "pieces_vertex", "pieces_fragment", nearest_shown({})),
		glass: pipeline(PIECES_SHADER, "pieces_vertex", "glass_fragment", nearest_shown(laid_over)),
		sky: pipeline(SKY_SHADER, "sky_vertex", "sky_fragment", nearest_shown({ depth_write: false, depth_test: "greater-equal" })),
		movers: pipeline(MOVERS_SHADER, "parts_vertex", "parts_fragment", nearest_shown({})),
		lens: pipeline(LAMPS_SHADER, "lens_vertex", "lens_fragment", nearest_shown({ depth_bias: [4, 2] })),
		glow: pipeline(LAMPS_SHADER, "glow_vertex", "glow_fragment", nearest_shown(laid_over)),
	}
}

// what all cities share: the pipelines, the shadow map round the eye
function world_on_gpu(detail) {
	const caster = { depth_only: true, depth_bias: [2, 2.5] }
	const laid_over = { blend: "premultiplied", depth_write: false }
	return {
		...seen_pipelines(),
		under: pipeline(UNDER_SHADER, "under_vertex", "under_fragment", nearest_shown({ ...laid_over, depth_bias: [8, 4] })),
		blot: pipeline(PIECES_SHADER, "pieces_vertex", "blot_fragment", nearest_shown({ ...laid_over, depth_bias: [8, 4] })),
		picture: pipeline(PICTURE_SHADER, "picture_vertex", "picture_fragment", nearest_shown({})),
		faces_caster: pipeline(FACES_CASTER, "faces_caster", "", caster),
		parts_caster: pipeline(PARTS_CASTER, "parts_caster", "", caster),
		leaves_caster: pipeline(PARTS_CASTER, "parts_caster", "leaves_caster", caster),
		panes_caster: pipeline(PANES_CASTER, "panes_caster", "", caster),
		piece_caster: pipeline(PIECES_CASTER, "pieces_caster", "", caster),
		movers_caster: pipeline(MOVERS_CASTER, "parts_caster", "", caster),
		under_movers: pipeline(UNDER_MOVERS_SHADER, "under_vertex", "under_fragment", nearest_shown({ ...laid_over, depth_bias: [8, 4] })),
		// the numbers of what drives, by the view that shows it: a new buffer each frame
		moving: new Map(),
		// what a pipeline without corners of its own is still handed
		nothing: buffer(new Float32Array(4)),
		near: near_of(detail),
		// the plants' picture is the same in every pack: kept once for each that differs
		twigs: [],
	}
}

// the leaves' picture on the GPU, one for all cities that brought the same
function twigs_of(world, leaves) {
	let told = 0
	for (let index = 0; index < leaves.pixels.length; index += 4099) {
		told = (told * 31 + leaves.pixels[index]) % 1000000007
	}
	let kept = world.gpu.twigs.find((one) => one.side === leaves.side && one.told === told)
	if (kept === undefined) {
		kept = { side: leaves.side, told, image: image_shaped(leaves.pixels, { wrap_u: "clamp", wrap_v: "clamp", width: leaves.side, height: leaves.side, mipmaps: true }) }
		world.gpu.twigs.push(kept)
	} else {
		// another city brought it
	}
	return kept.image
}

export function has_plants(world, name) {
	return world.plants.has(name)
}

export function add_plants(world, name, { pixels, side }) {
	world.plants.set(name, { pixels, side, image: undefined })
}

// the pixels of plants' pictures that are on the GPU now, each said once
export function plants_taken(world) {
	const answer = world.taken
	world.taken = []
	return answer
}

// the picture a city's packs name, on the GPU: made once for all of them
function named_twigs(world, name) {
	const plants = world.plants.get(name)
	if (plants.image === undefined) {
		plants.image = picture_image({ pixels: plants.pixels, width: plants.side, height: plants.side }, true)
		world.taken.push(plants.pixels)
		plants.pixels = undefined
	} else {
		// another city brought it
	}
	return plants.image
}

// the box of a city's own houses, for its shadow map: over the shores round it the map's texels would be metres wide. A stretch
// has no shores: all of it
function shadow_box(record) {
	const windows = record.squares.filter((square) => square.pane !== undefined)
	const across = (square, axis) => 0.5 * (square.low[axis] + square.high[axis])
	const count = windows.reduce((sum, square) => sum + square.pane[1], 0)
	const by_well = windows.some((square) => Math.hypot(across(square, 0), across(square, 2)) < 200)
	const middle = by_well || count === 0 ? [0, 0] : [0, 2].map((axis) => windows.reduce((sum, square) => sum + across(square, axis) * square.pane[1], 0) / count)
	const own = record.squares.filter((square) => Math.max(Math.abs(across(square, 0) - middle[0]), Math.abs(across(square, 2) - middle[1])) < CITY)
	const held = count === 0 || own.length === 0 || record.stretch !== undefined ? record.squares : own
	return {
		low: [0, 1, 2].map((axis) => held.reduce((least, square) => Math.min(least, square.low[axis]), Infinity)),
		high: [0, 1, 2].map((axis) => held.reduce((most, square) => Math.max(most, square.high[axis]), -Infinity)),
	}
}

// the city's own shadow map, still without any shadow in it. A city without light of its own (the far houses) has a tiny
// one that covers nothing: all of it is sunny
function far_map(city, detail) {
	const { low, high } = shadow_box(city.record)
	const middle = [0, 1, 2].map((axis) => 0.5 * (low[axis] + high[axis]))
	const half = 0.5 * Math.hypot(high[0] - low[0], high[2] - low[2])
	// a roadside (roadsides.py) is ground with its rails and lamps: it casts no shadow worth a map
	const plain = city.light.everywhere && (city.stands_for.size === 0 || city.record.roadside === true)
	const texels = plain ? 4 : Math.min(detail.far_texels, Math.ceil(2 * half / FAR_TEXEL))
	const map = target(texels, texels, { depth_only: true })
	pass(map, [], [0, 0, 0, 1])
	return plain ? { map, half: 0.01, texels, light: light_view([0, 5000, 0], 0.01, texels, 1, 1), plain } : { map, half, texels, light: light_view(middle, half, texels, half + 80, half + 80), plain }
}

// A city's models as the GPU keeps them: { corners() (their bytes), triangles(part, number) ({ triangles (a buffer), count }) }. With no
// fine ones wanted those that have a plain form are left out, three quarters of all: the others' corners then close up. (Each model's
// corners stand by themselves in a pack, one model's after the other's.)
function models_kept(city, detail) {
	const { record, parts } = city
	const whole = parts.subarray(0, record.part_corners * PART_CORNER_BYTES)
	const every = new Uint32Array(parts.buffer, parts.byteOffset + record.part_triangles_from, (parts.byteLength - record.part_triangles_from) / 4)
	// where each model's corners begin in the pack, and among those kept
	const starts = record.parts.map((part) => lowest(every, part.triangles))
	const ends = record.parts.map((part, number) => number + 1 < record.parts.length ? starts[number + 1] : record.part_corners)
	const left_out = record.parts.map((part) => fine_share(part, detail) === 0 && part.afar !== undefined)
	const moved_to = []
	let kept = 0
	record.parts.forEach(function place_model(part, number) {
		moved_to.push(kept)
		kept += left_out[number] ? 0 : ends[number] - starts[number]
	})
	return {
		corners() {
			let answer = whole
			if (kept < record.part_corners) {
				answer = new Uint8Array(kept * PART_CORNER_BYTES)
				record.parts.forEach(function copy_model(part, number) {
					if (left_out[number] === false) {
						answer.set(whole.subarray(starts[number] * PART_CORNER_BYTES, ends[number] * PART_CORNER_BYTES), moved_to[number] * PART_CORNER_BYTES)
					} else {
						// never drawn
					}
				})
			} else {
				// all of them
			}
			return answer
		},
		triangles(part, number) {
			const [first, count] = left_out[number] ? [0, 0] : part.triangles
			const own = new Uint32Array(every.subarray(first * 3, (first + count) * 3))
			const back = starts[number] - moved_to[number]
			if (back > 0) {
				for (let index = 0; index < own.length; index += 1) {
					own[index] -= back
				}
			} else {
				// where they were
			}
			return { triangles: buffer(own), count: count * 3 }
		},
	}
}

// the lowest corner a model's triangles name
function lowest(every, [first, count]) {
	let least = Infinity
	for (let index = first * 3; index < (first + count) * 3; index += 1) {
		least = Math.min(least, every[index])
	}
	return least
}

// the trees beside the road told to the GPU, in a byte of each placed thing that no colour uses
function mark_trees(world, city) {
	const { record, numbers, places } = city
	if (world.beside_road !== undefined) {
		const trees = record.parts.map(is_tree)
		for (let number = 0; number < record.placed; number += 1) {
			const at = number * PLACED_NUMBERS
			if (trees[numbers[at + 5] >>> 16]) {
				numbers[at + 6] = (numbers[at + 6] & 0xffffff) + (world.beside_road(places[at], places[at + 2]) ? 0x1000000 : 0)
			} else {
				// no tree
			}
		}
	} else {
		// no road: every tree as it grew
	}
}

// what is still to do before a city can be drawn, small steps: { steps, next: 0, made (what they made so far) }
function making_of(world, city) {
	const { record, squares, parts, placed, light, leaves } = city
	const made = { squares: record.squares.map(() => undefined), pictured: [], part_triangles: [], twigs: undefined, far: undefined }
	const steps = []
	let batch = []
	let bytes = 0
	function close_batch() {
		if (batch.length > 0) {
			const own = batch
			steps.push(function squares_step() {
				for (const index of own) {
					made.squares[index] = { corners: buffer(corners_with_whole(squares[index])), told: "", leveled: squares[index].leveled, ...level_buffers(record.squares[index].cells === undefined ? levels_apart(squares[index]) : { medium: squares[index].triangles }) }
				}
			})
			batch = []
			bytes = 0
		} else {
			// nothing gathered
		}
	}
	squares.forEach(function gather(square, index) {
		if (square !== undefined) {
			batch.push(index)
			bytes += square.corners.length + square.triangles.length * 4
			if (bytes > STEP_BYTES) {
				close_batch()
			} else {
				// room for more
			}
		} else {
			// only things stand there
		}
	})
	close_batch()
	let cutting = []
	let triangles_cut = 0
	squares.forEach(function gather_cut(square, index) {
		cutting.push(index)
		triangles_cut += square === undefined ? 0 : square.count / 3
		if (triangles_cut > STEP_TRIANGLES || index === squares.length - 1) {
			const own = cutting
			steps.push(function cells_step() {
				for (const index of own) {
					city.cells[index] = cells_of(city, index)
				}
			})
			cutting = []
			triangles_cut = 0
		} else {
			// room for more
		}
	})
	for (const piece of city.pictured) {
		steps.push(function pictured_step() {
			made.pictured.push(pictured_on_gpu(piece))
		})
	}
	const models = models_kept(city, world.detail)
	steps.push(function corners_step() {
		made.part_corners = buffer(models.corners())
	})
	steps.push(function triangles_step() {
		made.part_triangles = record.parts.map((part, number) => models.triangles(part, number))
	})
	steps.push(function placed_step() {
		mark_trees(world, city)
		made.placed = buffer(placed)
	})
	steps.push(function numbers_step() {
		const looks = new Float32Array(record.parts.length * LOOK_NUMBERS)
		record.parts.forEach(function keep_look(part, number) {
			looks.set(part.look ?? [0, 1, 1, 0], number * LOOK_NUMBERS)
		})
		const every = new Uint32Array(record.placed)
		for (let number = 0; number < record.placed; number += 1) {
			every[number] = number
		}
		made.looks = buffer(looks)
		made.every = buffer(every)
	})
	steps.push(function light_step() {
		made.light = picture_image({ pixels: light.light, width: light.width, height: light.height }, false)
	})
	steps.push(function side_step() {
		made.side = picture_image({ pixels: light.side, width: light.width, height: light.height }, false)
	})
	steps.push(function twigs_step() {
		made.twigs = leaves === undefined ? named_twigs(world, record.leaves_name) : twigs_of(world, leaves)
	})
	steps.push(function reaches_step() {
		city.reaches = reaches_of(city, world.detail)
		city.forms = forms_of(city, world.detail)
		city.seen_to = seen_to_of(city, world.detail)
		city.footprints = footprints_of(city)
		city.lamps = lamp_places_of(city)
	})
	steps.push(function map_step() {
		made.far = far_map(city, world.detail)
		// the GPU keeps the corners and the leaves' picture: the ones here are let go. A square another city may stand for keeps
		// its triangles, to be cut
		city.squares = undefined
		city.pictured = undefined
		city.parts = undefined
		city.leaves = undefined
		city.gpu = made
	})
	return { steps, next: 0, made }
}

export function ready_city(world, city) {
	if (world.gpu === undefined) {
		world.gpu = world_on_gpu(world.detail)
	} else {
		// made at the first draw
	}
	let more = city.gpu === undefined
	if (more) {
		if (city.making === undefined) {
			city.cells = city.record.squares.map(() => undefined)
			city.making = making_of(world, city)
		} else {
			city.making.steps[city.making.next]()
			city.making.next += 1
			if (city.making.next === city.making.steps.length) {
				city.making = undefined
				more = false
			} else {
				// more to do
			}
		}
	} else {
		// all of it is there
	}
	return more
}

// one of a pack's pictured things on the GPU (city_pack.js pictured_of)
function pictured_on_gpu({ name, low, high, cards, pictures, layers }) {
	return {
		name, low, high, cards,
		pictures: pictures.map(({ pixels, side }) => picture_image({ pixels, width: side[0], height: side[1] }, true)),
		layers: layers.map(({ seen, corners, spots, triangles }) => ({ seen, corners: buffer(corners), spots: buffer(spots), triangles: buffer(triangles), count: triangles.length })),
	}
}

// the pictured things of a city that are drawn: the far city's only where no other city brings the same
function pictured_here(world, city) {
	const others = city.record.far === true ? world.cities.filter((one) => one !== city && one.gpu !== undefined).flatMap((one) => one.gpu.pictured.map(({ name }) => name)) : []
	return city.gpu.pictured.filter(({ name }) => others.includes(name) === false)
}

// the share of TREE_NEAR and TREE_FAR that holds on a weaker device: close by, cards show for what they are
function trees_share(kind) {
	return Math.max(0.8, kind.always / MAIN.always)
}

// how far a layer is drawn: the farthest as far as anything is, the others their own metres, fewer on a weaker device (detail.js)
export function layer_reach(seen, kind) {
	return seen >= 5000 ? Infinity : seen > 75 ? seen * kind.medium / MAIN.medium : seen * kind.close / MAIN.close
}

// their draws: a layer as far as it is seen, the first always, the last metres of the others thinned out dot by dot. A phone's graphics chip
// leaves out what is covered, but not under faces that may be thinned out: so a layer is drawn that way only where some of it
// ends, and the finest, which covers the others, comes first
function pictured_draws(world, city, seen, sides, uniforms, images, kind) {
	const { gpu } = world
	const trees_from = TREE_NEAR * trees_share(kind)
	const draws = []
	for (const piece of pictured_here(world, city).filter((one) => box_seen(sides, one, 0))) {
		const away = box_away(piece, seen.eye)
		const farthest = Math.hypot(...[0, 1, 2].map((axis) => Math.max(Math.abs(piece.low[axis] - seen.eye[axis]), Math.abs(piece.high[axis] - seen.eye[axis]))))
		const [afar, near] = [piece.pictures[0], piece.pictures[1] ?? piece.pictures[0]]
		for (const { seen: seen_to, corners, spots, triangles, count } of [...piece.layers].reverse()) {
			const reach = layer_reach(seen_to, kind)
			if (away < Math.min(reach, kind.sight) && (piece.cards !== true || farthest > trees_from)) {
				const whole = farthest < reach * (1 - FADE)
				const frame = whole ? new Float32Array(uniforms) : frame_from(uniforms, 0, reach * (1 - FADE), reach)
				frame.set([kind.close * (1 - FADE), kind.close, trees_from], PIECE_AT)
				draws.push({ away, draw: { pipeline: piece.cards === true ? gpu.cards : whole ? gpu.pictured : gpu.fading_pictured, vertices: gpu.nothing, indices: triangles, count, uniforms: frame, images: [...images, afar, reach === Infinity ? afar : near], buffers: [corners, spots] } })
			} else {
				// too far away, or its trees stand there as models
			}
		}
	}
	return draws
}

// a square's faces as they are drawn: far away its first level with the whole walls, from middle distance the first two, near by the
// third as well (city_pack.js)
const LEVELS = ["far", "medium", "close"]

// what is drawn of a square's levels ({ far, medium, close, leveled }) so far away: [{ ...level, fades }]; kind: reach_of
export function drawn_levels({ far, medium, close, leveled }, away, kind) {
	// a pack without levels says only what is finer than a pixel from the medium distance on
	const near = close !== undefined && away < (leveled ? kind.close : kind.medium)
	const first = away > kind.medium && far !== undefined ? far : medium
	return [{ ...first, fades: false }, ...(near ? [{ ...close, fades: leveled }] : [])].filter((level) => level.count > 0)
}

// how far a detail (detail.js) draws each kind from the eye, metres
export function reach_of(detail) {
	return lessened(MAIN, detail)
}

// a square's corners, those of its whole walls behind them
function corners_with_whole({ corners, whole }) {
	let answer = corners
	if (whole !== undefined) {
		answer = new Uint8Array(corners.length + whole.corners.length)
		answer.set(corners)
		answer.set(whole.corners, corners.length)
	} else {
		// it has none
	}
	return answer
}

// the triangles of each level's draw: { far, medium, close }; far is undefined where it is as medium is, close where there is nothing
export function levels_apart({ corners, triangles, count, base, coarse, whole }) {
	const levels = { far: undefined, medium: triangles.subarray(0, coarse), close: count > coarse ? triangles.subarray(coarse, count) : undefined }
	if (whole !== undefined || base < coarse) {
		const first = corners.length / FACE_CORNER_BYTES
		levels.far = new Uint32Array(base + (whole?.triangles.length ?? 0))
		levels.far.set(triangles.subarray(0, base))
		for (let index = base; index < levels.far.length; index += 1) {
			levels.far[index] = whole.triangles[index - base] + first
		}
	} else {
		// one form for both
	}
	return levels
}

// each level's triangles on the GPU: { far, medium, close }, each { triangles, count } or undefined
function level_buffers(lists) {
	const made = {}
	LEVELS.forEach(function put_level(level) {
		const list = lists[level]
		// nothing left of a level is a buffer all the same, of which nothing is drawn
		made[level] = list === undefined ? undefined : { triangles: buffer(list.length > 0 ? new Uint32Array(list) : new Uint32Array(3)), count: list.length }
	})
	return made
}

// triangles put in the order of the squares of 64 metres they lie in, so some can be left out: { triangles, spans: [{ number, first, count }] }
function by_square(corners, triangles) {
	const data = new DataView(corners.buffer, corners.byteOffset, corners.byteLength)
	const gathered = new Map()
	for (let at = 0; at < triangles.length; at += 3) {
		let x = 0
		let z = 0
		for (let corner = 0; corner < 3; corner += 1) {
			const from = triangles[at + corner] * FACE_CORNER_BYTES
			x += data.getFloat32(from, true) / 3
			z += data.getFloat32(from + 8, true) / 3
		}
		const number = square_number(x, z)
		const list = gathered.get(number)
		if (list !== undefined) {
			list.push(at)
		} else {
			gathered.set(number, [at])
		}
	}
	const ordered = new Uint32Array(triangles.length)
	const spans = []
	let first = 0
	for (const [number, list] of gathered.entries()) {
		spans.push({ number, first, count: list.length * 3 })
		for (const at of list) {
			ordered[first] = triangles[at]
			ordered[first + 1] = triangles[at + 1]
			ordered[first + 2] = triangles[at + 2]
			first += 3
		}
	}
	return { triangles: ordered, spans }
}

// The faces of a square that another city may stand for (it holds none of this one's own houses), level by level as by_square says. A
// square of the pack may be a joined one: pack_city.py joins near-empty ones
function cells_of(city, index) {
	const square = city.record.squares[index]
	const faces = city.squares[index]
	let cells
	const own = [square_number(square.low[0], square.low[2]), square_number(0.5 * (square.low[0] + square.high[0]), 0.5 * (square.low[2] + square.high[2]))].some((number) => city.stands_for.has(number))
	if (faces !== undefined && square.cells !== undefined) {
		// the pack says which square of 64 m each run of its triangles belongs to, a house whole to one: [column, row, triangles]
		const spans = []
		let first = 0
		for (const [column, row, count] of square.cells) {
			spans.push({ number: (column + ROW / 2) * ROW + row + ROW / 2, first, count: count * 3 })
			first += count * 3
		}
		// a copy: the pack's own bytes are given back once the GPU has them (world.js)
		cells = { medium: { triangles: new Uint32Array(faces.triangles), spans } }
	} else if (faces !== undefined && own === false) {
		const corners = corners_with_whole(faces)
		const levels = levels_apart(faces)
		cells = {}
		for (const level of LEVELS.filter((one) => levels[one] !== undefined)) {
			cells[level] = by_square(corners, levels[level])
		}
	} else {
		// its own houses, never left out
	}
	return cells
}

// one level's triangles without the squares hidden; spans: what is left
function spans_joined({ triangles, spans }, hidden) {
	const left = spans.filter((span) => hidden.has(span.number) === false)
	const joined = new Uint32Array(left.reduce((sum, span) => sum + span.count, 0))
	let at = 0
	for (const span of left) {
		joined.set(triangles.subarray(span.first, span.first + span.count), at)
		at += span.count
	}
	return joined
}

// a city's squares without what other cities stand for
function cut_city(world, city) {
	const hidden = world.hidden_from.get(city)
	city.gpu.squares.forEach(function cut_square(faces, index) {
		const cells = faces === undefined ? undefined : city.cells[index]
		if (cells !== undefined) {
			const numbers = new Set(LEVELS.flatMap((level) => cells[level]?.spans.map((span) => span.number) ?? []))
			const left = [...numbers].filter((number) => hidden.has(number) === false)
			// what is left of it, in words: "" is all of it, "left " alone nothing
			const told = left.length === numbers.size ? "" : `left ${left.join(" ")}`
			if (told !== faces.told) {
				LEVELS.filter((level) => faces[level] !== undefined).forEach((level) => buffer_close(faces[level].triangles))
				const lists = {}
				for (const level of LEVELS.filter((one) => cells[one] !== undefined)) {
					lists[level] = spans_joined(cells[level], hidden)
				}
				Object.assign(faces, level_buffers(lists), { told })
			} else {
				// as it was
			}
		} else {
			// never cut
		}
	})
	city.cut = true
}

// The world to a shadow map that covers half metres either side of middle. Its axes go with the sun alone and its middle
// moves in whole texels: what stands still keeps its texels, so no edge crawls
function light_view(middle, half, texels, behind, below) {
	const right = normalized(cross([0, 1, 0], SUN))
	const up = cross(SUN, right)
	const texel = 2 * half / texels
	const across = Math.floor(dot(middle, right) / texel) * texel
	const upward = Math.floor(dot(middle, up) / texel) * texel
	const near = -dot(middle, SUN) - behind
	const deep = behind + below
	return new Float32Array([
		right[0] / half, up[0] / half, -SUN[0] / deep, 0,
		right[1] / half, up[1] / half, -SUN[1] / deep, 0,
		right[2] / half, up[2] / half, -SUN[2] / deep, 0,
		-across / half, -upward / half, -near / deep, 1,
	])
}

// ---------------------------------------------------------------------------
// What is seen, and as what
// ---------------------------------------------------------------------------

// the four sides of what a view sees, each [x, y, z, w]: a place's distance inside it in metres
function sides_of(view) {
	return [[0, 1], [0, -1], [1, 1], [1, -1]].map(function side([row, way]) {
		const plane = [0, 1, 2, 3].map((column) => view[column * 4 + 3] + way * view[column * 4 + row])
		const length = Math.hypot(plane[0], plane[1], plane[2])
		return plane.map((value) => value / length)
	})
}

// whether some of a box is within the sides, or less than margin metres outside
function box_seen(sides, square, margin) {
	return sides.every((side) => side[0] * (side[0] > 0 ? square.high[0] : square.low[0]) + side[1] * (side[1] > 0 ? square.high[1] : square.low[1]) + side[2] * (side[2] > 0 ? square.high[2] : square.low[2]) + side[3] > -margin)
}

// metres from a place to the nearest of a box, 0 inside it
function box_away(square, place) {
	const across = Math.max(square.low[0] - place[0], 0, place[0] - square.high[0])
	const high = Math.max(square.low[1] - place[1], 0, place[1] - square.high[1])
	const deep = Math.max(square.low[2] - place[2], 0, place[2] - square.high[2])
	return Math.sqrt(across * across + high * high + deep * deep)
}

// whether a box can throw a shadow into a map: its picture in the light's view touches the map's square
function box_casts(light, square) {
	const middle = [0, 1, 2].map((axis) => 0.5 * (square.low[axis] + square.high[axis]))
	const half = [0, 1, 2].map((axis) => 0.5 * (square.high[axis] - square.low[axis]))
	return [0, 1].every((row) => Math.abs(light[row] * middle[0] + light[4 + row] * middle[1] + light[8 + row] * middle[2] + light[12 + row]) < 1 + Math.abs(light[row]) * half[0] + Math.abs(light[4 + row]) * half[1] + Math.abs(light[8 + row]) * half[2])
}

// how far each of a city's models is drawn fine by an eye that moves so fast (metres a second), metres, squared
function fine_edges(world, city, kind, speed) {
	return city.forms.to.map(function edge_of(to, part) {
		const share = city.forms.trees[part] ? kind.trees : kind.fine
		const edge = to === 0 || share === 0 ? 0 : to * share * world.fine_reach + speed * world.fine_ahead
		return edge * edge
	})
}

// the things of a square's span that stand nearer than reach go to their part's list, the others to rest (when there is one);
// seen_to: how far each placed thing is seen, when that is told; those beyond from metres go to rest too;
// hidden: the squares another city stands for, a thing on one of them is left out (its own square, not that of the joined square
// it is listed in); fine_to: how far each model is drawn fine (fine_edges); trees_to: the share of TREE_NEAR and TREE_FAR that holds;
// sight: how far a tree is seen that has a plainest form
function choose_span(city, span, eye, reach, lists, rest, seen_to, from, hidden, fine_to, trees_to, sight) {
	const { numbers, places } = city
	const { afar, beyond, distant, distant_from } = city.forms
	const trees = trees_to * trees_to
	for (let number = span[0]; number < span[0] + span[1]; number += 1) {
		const at = number * PLACED_NUMBERS
		const x = places[at] - eye[0]
		const y = places[at + 1] - eye[1]
		const z = places[at + 2] - eye[2]
		const away = x * x + y * y + z * z
		const part = numbers[at + 5] >>> 16
		const to = seen_to === undefined ? reach : seen_to[number] + SPARE_METRES
		const stood_for = hidden.size > 0 && hidden.has(square_number(places[at], places[at + 2]))
		// a tree with cards of its own
		const tree = beyond !== undefined && numbers[at + 7] >>> 24 === 1 && away >= trees * TREE_NEAR * TREE_NEAR
		// a tree of the far city: from its own metres on the plainest crown, as far as anything is seen
		const plainest = distant_from[part] > 0 && away >= distant_from[part] * distant_from[part]
		if (plainest && stood_for === false && away < sight * sight) {
			lists[distant[part]].push(number)
		} else if (distant_from[part] > 0 && plainest === false && stood_for === false) {
			lists[part].push(number)
		} else if (tree && beyond[part] >= 0 && away < trees * TREE_FAR * TREE_FAR) {
			lists[beyond[part]].push(number)
		} else if (tree) {
			// its cards alone
		} else if (distant[part] >= 0 && away >= TREE_DISTANT * TREE_DISTANT && away < to * to && stood_for === false) {
			lists[distant[part]].push(number)
		} else if (away < to * to && stood_for === false) {
			lists[away > fine_to[part] ? afar[part] : part].push(number)
		} else {
			// too far away to be seen as it is, or another city stands for where it stands
		}
		if (rest !== undefined && away >= from * from && stood_for === false) {
			rest.push(number)
		} else {
			// not shown as a pane
		}
	}
}

// a choice begun: the squares near enough to be looked through, the nearest first
function begin_choice(world, seen, view, kind) {
	const sides = sides_of(view)
	const spare = kind.fades ? SPARE_TURN : 0.08
	const work = []
	for (const city of world.cities.filter((one) => one.gpu !== undefined)) {
		city.record.squares.forEach(function look_at_square(square, index) {
			const away = box_away(square, seen.eye)
			if (away < (city.forms.reaches_far ? Math.max(kind.always, Math.min(kind.sight, FARTHEST)) : kind.always) && (square.pane ?? square.always ?? square.near ?? square.letter ?? square.inside) !== undefined && (away < NEAR_HALF * 1.5 && kind.mirror === false || box_seen(sides, square, 4 + spare * away))) {
				work.push({ city, square, index, away })
			} else {
				// out of sight, or nothing stands there
			}
		})
	}
	const speed = Math.hypot(...(seen.moving ?? [0, 0, 0]))
	const lists = new Map()
	for (const city of world.cities.filter((one) => one.gpu !== undefined)) {
		lists.set(city, { parts: city.record.parts.map(() => []), panes: [], own: new Set(), hidden: world.hidden_from.get(city), fine_to: fine_edges(world, city, kind, speed) })
	}
	return { work, next: 0, lists, eye: seen.eye, forward: seen.forward, kind }
}

// some more squares looked through, until about kind.scanned things were; true once all are
function go_on_choosing(making) {
	const { work, lists, eye, kind } = making
	const spare = kind.fades ? SPARE_METRES : 0
	const reach = kind.fades ? SEEN_MOST * kind.things : kind.near
	let scanned = 0
	while (making.next < work.length && scanned < kind.scanned) {
		const { city, square, index, away } = work[making.next]
		const own = lists.get(city)
		const spans = [[square.always, kind.always], [square.near, reach], [square.letter, kind.fades ? SEEN_MOST * kind.things : kind.letter], [square.inside, kind.inside]]
		for (const [span, to] of spans) {
			if (span !== undefined && (away < to + spare || span === square.always && city.forms.reaches_far)) {
				choose_span(city, span, eye, to + spare, own.parts, undefined, kind.fades && (span === square.near || span === square.letter) ? city.seen_to : undefined, 0, own.hidden, own.fine_to, trees_share(kind), Math.min(kind.sight, FARTHEST))
				scanned += span[1]
			} else {
				// none there, or too far
			}
		}
		if (away < kind.detailed + spare) {
			if (square.pane !== undefined) {
				choose_span(city, square.pane, eye, kind.detailed + spare, own.parts, own.panes, undefined, kind.fades ? kind.detailed * (1 - FADE) - spare : kind.detailed, own.hidden, own.fine_to, 1, 0)
				scanned += square.pane[1]
			} else {
				// no windows
			}
			own.own.add(index)
		} else {
			// all its windows are panes
		}
		making.next += 1
	}
	return making.next >= work.length
}

// a finished choice put on the GPU. For each city: { numbers (a buffer), parts: [{ part, first, count }], panes: { first, count }, own:
// which squares' panes are among them }
function keep_choice(choice, making) {
	for (const old of choice.of.values()) {
		buffer_close(old.numbers)
	}
	choice.of = new Map()
	for (const [city, { parts, panes, own }] of making.lists.entries()) {
		const total = parts.reduce((sum, list) => sum + list.length, panes.length)
		const chosen = new Uint32Array(Math.max(1, total))
		const kept = []
		let at = 0
		parts.forEach(function keep_list(list, part) {
			if (list.length > 0) {
				kept.push({ part, first: at, count: list.length })
				chosen.set(list, at)
				at += list.length
			} else {
				// none of these near
			}
		})
		chosen.set(panes, at)
		choice.of.set(city, { numbers: buffer(chosen), parts: kept, panes: { first: at, count: panes.length }, own })
	}
	choice.eye = making.eye
	choice.forward = making.forward
	choice.making = undefined
}

// what is drawn of the placed things from here, as the view of this name last chose: made anew, a little a frame, once the eye
// moved or turned enough, or a city came or went
function chosen_from(world, name, seen, view, kind) {
	let choice = world.choices.get(name)
	if (choice === undefined) {
		choice = { of: new Map(), eye: [Infinity, 0, 0], forward: seen.forward, making: undefined, version: -1 }
		world.choices.set(name, choice)
	} else {
		// seen before
	}
	const away = Math.hypot(choice.eye[0] - seen.eye[0], choice.eye[1] - seen.eye[1], choice.eye[2] - seen.eye[2])
	const turned = dot(choice.forward, seen.forward)
	const changed = choice.version !== world.version
	const jumped = !(away < JUMP_METRES) || turned < JUMP_TURN || changed || kind.scanned === Infinity
	if (choice.making === undefined && (away > CHOOSE_METRES || !(away < JUMP_METRES) || turned < CHOOSE_TURN || changed)) {
		choice.making = begin_choice(world, seen, view, kind)
	} else {
		// still near enough where it was chosen, or being made
	}
	if (choice.making !== undefined) {
		if (jumped && (changed || dot(choice.making.forward, seen.forward) < CHOOSE_TURN)) {
			choice.making = begin_choice(world, seen, view, kind)
		} else {
			// begun from here
		}
		let done = go_on_choosing(choice.making)
		while (jumped && done === false) {
			done = go_on_choosing(choice.making)
		}
		if (done) {
			keep_choice(choice, choice.making)
			choice.version = world.version
		} else {
			// the rest in the next frames
		}
	} else {
		// nothing to choose
	}
	return choice
}

// ---------------------------------------------------------------------------
// The numbers of a frame (city_shader.js FRAME)
// ---------------------------------------------------------------------------

function frame_of(world, city, seen, view) {
	const { near } = world.gpu
	const { far } = city.gpu
	const { light } = city
	const frame = new Float32Array(FRAME_FLOATS)
	frame.set(view, 0)
	frame.set(near.light, 16)
	frame.set(far.light, 32)
	frame.set([SUN[0], SUN[1], SUN[2], 1], 48)
	frame.set([...SUN_LIGHT, seen.exposure], 52)
	frame.set([...SKY_LIGHT, HAZE], 56)
	frame.set([seen.eye[0], seen.eye[1], seen.eye[2], 0], 60)
	const { near_texels, goods } = world.detail
	frame.set([1 / near_texels, 1 / far.texels, 2 * NEAR_HALF / near_texels, 2 * far.half / far.texels], 64)
	frame.set([light.from[0], light.from[1], light.from[2], seen.time], 68)
	frame.set([light.cell[0], light.cell[1], light.cell[2], goods], 72)
	frame.set([light.cells[0], light.cells[1], light.cells[2], light.across], 76)
	frame.set(STILL, MODEL_AT)
	frame.set([world.leaves_from, 0, 0, 0], 100)
	return frame
}

// the same frame for a draw whose numbers begin at first; from and to: where what it draws fades away, metres (0: nowhere)
function frame_from(frame, first, from, to) {
	const own = new Float32Array(frame)
	own[FIRST_AT] = first
	own[FADE_AT] = from
	own[FADE_AT + 1] = to
	return own
}

// the frame of windows as flat pictures: where the walls are whole, some metres before their second level ends, they lie on them
function pane_frame(frame, first, fade, kind) {
	const own = frame_from(frame, first, fade * (1 - FADE), fade)
	own[FADE_AT + 2] = 0.95 * kind.medium
	return own
}

// the frame of one of the caller's own pieces; close: the view of what is inside the car
function piece_frame(frame, piece, close) {
	const own = new Float32Array(frame)
	if (piece.inside === true && close !== undefined) {
		own.set(close, 0)
	} else {
		// among the city
	}
	own[SHOWN_AT] = piece.shown ?? 1
	own.set(piece.model, MODEL_AT)
	own[FADE_AT] = piece.coat ?? 0
	own.set([piece.mix ?? 0, piece.shine ?? 0, piece.second === true ? 1 : 0, piece.air ?? 1], PIECE_AT)
	return own
}

// ---------------------------------------------------------------------------
// The city's own models stood somewhere
// ---------------------------------------------------------------------------

export function models_of(city, words) {
	const { record, numbers } = city
	const found = []
	record.parts.forEach(function first_of(part, number) {
		if (part.name.startsWith(words)) {
			let row = 0
			while (row < record.placed && numbers[row * PLACED_NUMBERS + 5] >>> 16 !== number) {
				row += 1
			}
			if (row < record.placed) {
				const at = row * PLACED_NUMBERS
				const bytes = city.placed.subarray(at * 4 + 24, at * 4 + 40)
				const size = [numbers[at + 4] & 65535, numbers[at + 4] >>> 16, numbers[at + 5] & 65535].map((value) => value / 2000)
				found.push({ part: part.name, size, colours: [0, 1, 2, 3].map((slot) => [bytes[slot * 4], bytes[slot * 4 + 1], bytes[slot * 4 + 2]]) })
			} else {
				// none stands in the city
			}
		} else {
			// another thing
		}
	})
	return found
}

export function stand(city, rows) {
	const { record } = city
	const sorted = rows.map((row) => ({ ...row, number: record.parts.findIndex((part) => part.name === row.part) })).sort((one, other) => one.number - other.number)
	const written = new Uint8Array(sorted.length * PLACED_NUMBERS * 4)
	const data = new DataView(written.buffer)
	const every = new Uint32Array(sorted.length)
	const parts = []
	sorted.forEach(function write_row(row, index) {
		const at = index * PLACED_NUMBERS * 4
		every[index] = index
		row.place.forEach((value, axis) => data.setFloat32(at + axis * 4, value, true))
		data.setFloat32(at + 12, row.turn, true)
		row.size.forEach((value, axis) => data.setUint16(at + 16 + axis * 2, Math.min(65535, Math.round(value * 2000)), true))
		data.setUint16(at + 22, row.number, true)
		row.colours.forEach((colour, slot) => colour.forEach((value, channel) => data.setUint8(at + 24 + slot * 4 + channel, value)))
		if (parts.length > 0 && parts[parts.length - 1].part === row.number) {
			parts[parts.length - 1].count += 1
		} else {
			parts.push({ part: row.number, first: index, count: 1 })
		}
	})
	return { city, placed: buffer(written), every: buffer(every), parts, shown: 1 }
}

export function give_back(stood) {
	buffer_close(stood.placed)
	buffer_close(stood.every)
}

// a soft shadow to lay on the ground (kind "blot"): wide and long metres in all, dark up to edge metres from its rim
export function make_blot(wide, long, edge) {
	const across = [-wide / 2, -wide / 2 + edge, wide / 2 - edge, wide / 2]
	const along = [-long / 2, -long / 2 + edge, long / 2 - edge, long / 2]
	const numbers = []
	function corner(column, row) {
		const dark = column > 0 && column < 3 && row > 0 && row < 3 ? 1 : 0
		numbers.push(across[column], 0, along[row], 0, 1, 0, dark, dark, dark, 0)
	}
	for (let column = 0; column < 3; column += 1) {
		for (let row = 0; row < 3; row += 1) {
			// a rim's corner is cut from its inner corner outwards, so it is round
			const turned = (column === 0) === (row === 0) && column !== 1 && row !== 1
			const order = turned ? [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] : [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]]
			for (const [right, down] of order) {
				corner(column + right, row + down)
			}
		}
	}
	return { vertices: buffer(new Float32Array(numbers)), count: numbers.length / 10 }
}

// ---------------------------------------------------------------------------
// What drives
// ---------------------------------------------------------------------------

// where the lamps of a city's vehicles are, for each part: undefined, or [{ front, left, place: [across, up, out] }], the middle of
// the corners painted as lamps on each side of its nose and its tail
function lamp_places_of(city) {
	const { record, parts } = city
	const corners = new Float32Array(parts.buffer, parts.byteOffset, record.part_corners * PART_CORNER_NUMBERS)
	const paints = new Uint32Array(parts.buffer, parts.byteOffset, record.part_corners * PART_CORNER_NUMBERS)
	const triangles = new Uint32Array(parts.buffer, parts.byteOffset + record.part_triangles_from, (parts.byteLength - record.part_triangles_from) / 4)
	return record.parts.map(function lamps_of_part(part) {
		let lamps = undefined
		if (part.name.startsWith("traffic ") && part.shows === "near") {
			const gathered = [true, false].flatMap((front) => [true, false].map((left) => ({ front, left, count: 0, place: [0, 0, 0] })))
			const [first, count] = part.triangles
			for (let index = first * 3; index < (first + count) * 3; index += 1) {
				const at = triangles[index] * PART_CORNER_NUMBERS
				const paint = paints[at + 8]
				const across = corners[at] + corners[at + 1]
				if ((paint === HEAD_PAINT || paint === TAIL_PAINT) && Math.abs(across) > 0.4) {
					const lamp = gathered.find((one) => one.front === (paint === HEAD_PAINT) && one.left === across > 0)
					lamp.count += 1
					lamp.place[0] += across
					lamp.place[1] += corners[at + 2] + corners[at + 3] + corners[at + 4]
					lamp.place[2] += corners[at + 5] + corners[at + 6]
				} else {
					// its body, or the lamp across its middle
				}
			}
			lamps = gathered.filter((one) => one.count > 0).map(({ front, left, count, place }) => ({ front, left, place: place.map((value) => value / count) }))
		} else {
			// it has no lamps that change
		}
		return lamps
	})
}

// a model by its name, from the first city on the GPU that has it: { city, number, afar (the same of its form for afar, if it has
// one) }, or undefined
function model_named(world, name) {
	let model = world.models.get(name)
	if (model === undefined) {
		for (const city of world.cities.filter((one) => one.gpu !== undefined)) {
			const number = model === undefined ? city.record.parts.findIndex((part) => part.name === name) : -1
			const afar = number >= 0 ? city.record.parts[number].afar : undefined
			const walks = name.startsWith(WALKS)
			const rides = name.startsWith(RIDES)
			model = number >= 0 ? { city, number, walks, rides, afar: afar === undefined ? undefined : { city, number: afar, walks, rides } } : model
		}
		if (model !== undefined) {
			world.models.set(name, model)
		} else {
			// no pack here has it
		}
	} else {
		// found before
	}
	return model
}

export function movers_missing(world, parts) {
	return parts.filter((name) => model_named(world, name) === undefined)
}

// the glows of one vehicle's lamps
function mover_glows(mover, lamps, way) {
	const { brake, signal, front } = mover.lamps
	const nose = mover.nose * Math.PI / 180
	const glows = []
	for (const lamp of lamps) {
		const signals = signal !== 0 && lamp.left === signal < 0
		const lit = signals || (lamp.front ? front : brake)
		if (lit) {
			const [across, up, out] = lamp.place
			const ahead = out * Math.cos(nose) - up * Math.sin(nose)
			// across is to its left
			glows.push({
				place: [mover.place[0] + way[0] * ahead + way[2] * across, mover.place[1] + up * Math.cos(nose) + out * Math.sin(nose), mover.place[2] + way[2] * ahead - way[0] * across],
				way: lamp.front ? way : [-way[0], 0, -way[2]], radius: lamp.front && !signals ? 0.13 : 0.1, colour: signals ? SIGNAL_LIGHT : lamp.front ? FRONT_LIGHT : BRAKE_LIGHT, strength: 1, glow_only: 1,
			})
		} else {
			// dark
		}
	}
	return glows
}

// what drives, and the lamps, put on the GPU for one view: { rows, every, groups: [{ model, lit_by (the city whose light it stands
// in), first, count }], lamps, lamp_count }. The view's last ones are given back
function movers_on_gpu(world, seen, name) {
	const { moving } = world.gpu
	const last = moving.get(name)
	if (last !== undefined) {
		buffer_close(last.rows)
		buffer_close(last.every)
		buffer_close(last.lamps)
		moving.delete(name)
	} else {
		// the first
	}
	const movers = seen.movers ?? []
	let answer = undefined
	if (movers.length > 0 || (seen.lamps ?? []).length > 0) {
		const lamps = [...(seen.lamps ?? [])]
		const placed = []
		for (const mover of movers) {
			const model = model_named(world, mover.part)
			const away = Math.hypot(mover.place[0] - seen.eye[0], mover.place[2] - seen.eye[2])
			if (model !== undefined && away < MOVERS_FADE_TO) {
				const fine = model.afar === undefined || !name.startsWith("mirror") && away < model.city.forms.to[model.number] * world.detail.fine * world.fine_reach
				placed.push({ mover, model: fine ? model : model.afar, lit_by: city_at(world, mover.place) })
				if (away < MOVERS_FADE_FROM) {
					const way = mover.heading * Math.PI / 180
					lamps.push(...mover_glows(mover, model.city.lamps[model.number] ?? [], [Math.sin(way), 0, -Math.cos(way)]))
				} else {
					// it fades
				}
			} else {
				// too far away, or no pack has it
			}
		}
		const order = (one) => world.cities.indexOf(one.lit_by) * 100000 + world.cities.indexOf(one.model.city) * 5000 + one.model.number
		placed.sort((one, other) => order(one) - order(other))
		const rows = new Uint8Array(Math.max(1, placed.length) * PLACED_NUMBERS * 4)
		const data = new DataView(rows.buffer)
		const every = new Uint32Array(Math.max(1, placed.length))
		const groups = []
		placed.forEach(function write_mover({ mover, model, lit_by }, index) {
			const at = index * PLACED_NUMBERS * 4
			const { brake, signal, front } = mover.lamps
			every[index] = index
			mover.place.forEach((value, axis) => data.setFloat32(at + axis * 4, value, true))
			// a model's front looks along +out: turned half round from its heading
			data.setFloat32(at + 12, Math.PI - mover.heading * Math.PI / 180, true)
			if (model.walks) {
				// in the nose's place: the phase in 16 bits, how much of the walk shows in 8, the size in 8 (0.5 to 1.2; of a bicycle
				// how far its front points up instead, -0.3 to 0.3 radians)
				const { phase, shown, size } = mover.walk ?? { phase: 0, shown: 0, size: 1 }
				const turned = Math.floor((phase - Math.floor(phase)) * 65536) % 65536
				const sized = Math.max(0, Math.min(255, Math.round((model.rides ? mover.nose * Math.PI / 180 / 0.6 + 0.5 : (size - 0.5) / 0.7) * 255)))
				data.setUint32(at + 16, turned + Math.max(0, Math.min(255, Math.round(shown * 255))) * 65536 + sized * 16777216, true)
			} else {
				data.setFloat32(at + 16, mover.nose * Math.PI / 180, true)
			}
			data.setUint32(at + 20, ((mover.number ?? index) % 65536) * 256 + (brake ? 1 : 0) + (signal < 0 ? 2 : signal > 0 ? 4 : 0) + (front ? 8 : 0), true)
			mover.colours.forEach((colour, slot) => colour.forEach((value, channel) => data.setUint8(at + 24 + slot * 4 + channel, value)))
			if (mover.rolled !== undefined) {
				data.setFloat32(at + 36, mover.rolled, true)
			} else {
				// its wheels stand still
			}
			const group = groups[groups.length - 1]
			if (group !== undefined && group.model === model && group.lit_by === lit_by) {
				group.count += 1
			} else {
				groups.push({ model, lit_by, first: index, count: 1 })
			}
		})
		const numbers = new Float32Array(Math.max(1, lamps.length) * LAMP_NUMBERS)
		lamps.forEach(function write_lamp(lamp, index) {
			numbers.set([...lamp.place, lamp.radius, ...lamp.way, lamp.strength, ...lamp.colour, lamp.glow_only ?? 0], index * LAMP_NUMBERS)
		})
		answer = { rows: buffer(rows), every: buffer(every), groups, lamps: buffer(numbers), lamp_count: lamps.length }
		moving.set(name, answer)
	} else {
		// nothing drives there
	}
	return answer
}

// the pipelines of those who walk, made when the first of them is drawn: a city without them does not wait for these
function walker_pipelines(gpu) {
	if (gpu.walkers === undefined) {
		gpu.walkers = {
			solid: pipeline(WALKERS_SHADER, "parts_vertex", "parts_fragment", nearest_shown({})),
			caster: pipeline(WALKERS_CASTER, "parts_caster", "", { depth_only: true, depth_bias: [2, 2.5] }),
			under: pipeline(UNDER_WALKERS_SHADER, "under_vertex", "under_fragment", nearest_shown({ blend: "premultiplied", depth_write: false, depth_bias: [8, 4] })),
		}
	} else {
		// made before
	}
	return gpu.walkers
}

// the draws of what drives: { solid, later }, or with casts what throws its shadow (solid alone); frames: city to its frame
function mover_draws(world, moving, frames, around, casts) {
	const { gpu } = world
	const solid = []
	const later = []
	const walking = moving.groups.some((group) => group.model.walks) ? walker_pipelines(gpu) : undefined
	for (const { model, lit_by, first, count } of moving.groups) {
		const { city, number, walks, rides } = model
		const triangles = city.gpu.part_triangles[number]
		const frame = frames.get(lit_by) ?? frames.get(around)
		const drawn = { vertices: gpu.nothing, indices: triangles.triangles, count: triangles.count, instances: count, buffers: [city.gpu.part_corners, moving.rows, moving.every] }
		if (casts) {
			solid.push({ ...drawn, pipeline: walks ? walking.caster : gpu.movers_caster, uniforms: frame_from(frame, first, 0, 0), images: [city.gpu.twigs] })
		} else {
			solid.push({ ...drawn, pipeline: walks ? walking.solid : gpu.movers, uniforms: frame_from(frame, first, MOVERS_FADE_FROM, MOVERS_FADE_TO), images: [...images_of(world, frames.has(lit_by) ? lit_by : around), city.gpu.twigs] })
			const print = rides ? RIDER_SHADE : walks ? WALKER_SHADE : city.footprints[number]
			later.push({ pipeline: walks ? walking.under : gpu.under_movers, vertices: gpu.nothing, count: 54, instances: count, uniforms: frame_from(frame, first, print[0], print[1]), buffers: [moving.rows, moving.every] })
		}
	}
	if (casts === false && moving.lamp_count > 0) {
		const lamp = { vertices: gpu.nothing, count: 6, instances: moving.lamp_count, uniforms: frames.get(around), images: images_of(world, around), buffers: [moving.lamps] }
		solid.push({ ...lamp, pipeline: gpu.lens })
		later.push({ ...lamp, pipeline: gpu.glow })
	} else {
		// no lamp, or none that throws a shadow
	}
	return { solid, later }
}

// ---------------------------------------------------------------------------
// The draws
// ---------------------------------------------------------------------------

// the draws of what the caller stood, for the picture or for a shadow map (casts); frames: city to its frame
function stood_draws(world, stood, frames, casts) {
	const { gpu } = world
	return stood.filter((one) => frames.has(one.city)).flatMap((one) => one.parts.map(function stood_draw({ part, first, count }) {
		const { city } = one
		const leafy = city.record.parts[part].leafy === true
		const triangles = city.gpu.part_triangles[world.detail.fine === 0 ? city.forms.afar[part] : part]
		const uniforms = frame_from(piece_frame(frames.get(city), { shown: one.shown, model: STILL }), first, 0, 0)
		const drawn = { vertices: gpu.nothing, indices: triangles.triangles, count: triangles.count, instances: count, uniforms, buffers: [city.gpu.part_corners, one.placed, one.every] }
		return casts ? { ...drawn, pipeline: leafy ? gpu.leaves_caster : gpu.parts_caster, images: [city.gpu.twigs] } : { ...drawn, pipeline: leafy ? gpu.leaves : gpu.parts, images: [...images_of(world, city), city.gpu.twigs] }
	}))
}

// the windows of squares that follow each other in the city's list are one run: [[first, count]]
function pane_runs(squares) {
	const runs = []
	for (const { pane } of squares.filter((square) => square.pane !== undefined).sort((one, other) => one.pane[0] - other.pane[0])) {
		const last = runs[runs.length - 1]
		if (last !== undefined && last[0] + last[1] === pane[0]) {
			last[1] += pane[1]
		} else {
			runs.push([pane[0], pane[1]])
		}
	}
	return runs
}

// the draws of a city that throw the shadows of a map (light: its view): the squares whose box touches it, and of the placed
// things all windows (chosen undefined: a whole city's map) or those chosen (the near one's)
function caster_draws(world, city, seen, light, chosen) {
	const { gpu } = world
	const { record } = city
	const own = city.gpu
	const whole = chosen === undefined
	const draws = []
	const uniforms = frame_of(world, city, seen, light)
	const with_panes = []
	record.squares.forEach(function cast_square(square, index) {
		if (box_casts(light, square)) {
			const faces = own.squares[index]
			// a whole city's map has texels of half a metre: the first two levels are more than it can show
			const levels = faces === undefined ? [] : [faces.medium, ...(whole ? [] : [faces.close])]
			for (const { triangles, count } of levels.filter((level) => level !== undefined && level.count > 0)) {
				draws.push({ pipeline: gpu.faces_caster, vertices: gpu.nothing, indices: triangles, count, uniforms, buffers: [faces.corners] })
			}
			if (whole || chosen.own.has(index) === false) {
				with_panes.push(square)
			} else {
				// among the chosen
			}
		} else {
			// its shadow falls elsewhere
		}
	})
	for (const piece of pictured_here(world, city).filter((one) => one.cards !== true && box_casts(light, one))) {
		// into a whole city's map what stands far away, near by its columns too
		for (const { corners, triangles, count } of piece.layers.filter((layer) => whole === false || layer.seen > 75)) {
			draws.push({ pipeline: gpu.faces_caster, vertices: gpu.nothing, indices: triangles, count, uniforms, buffers: [corners] })
		}
	}
	for (const [first, count] of pane_runs(with_panes)) {
		draws.push({ pipeline: gpu.panes_caster, vertices: gpu.nothing, count: 6, instances: count, uniforms: frame_from(uniforms, first, 0, 0), buffers: [own.placed, own.every] })
	}
	return draws
}

// the same for the placed things chosen: into a whole city's map only what is large enough for it to show, the plants
function chosen_casters(world, city, uniforms, chosen, whole) {
	const { gpu } = world
	const { record } = city
	const own = city.gpu
	const draws = []
	for (const { part, first, count } of chosen.parts.filter((one) => record.parts[one.part].shows !== "inside")) {
		const leafy = record.parts[part].leafy === true
		if (leafy || whole === false) {
			const triangles = own.part_triangles[part]
			draws.push({ pipeline: leafy ? gpu.leaves_caster : gpu.parts_caster, vertices: gpu.nothing, indices: triangles.triangles, count: triangles.count, instances: count, uniforms: frame_from(uniforms, first, 0, 0), images: [own.twigs], buffers: [own.part_corners, own.placed, chosen.numbers] })
		} else {
			// too small for a whole city's map
		}
	}
	if (whole === false && chosen.panes.count > 0) {
		draws.push({ pipeline: gpu.panes_caster, vertices: gpu.nothing, count: 6, instances: chosen.panes.count, uniforms: frame_from(uniforms, chosen.panes.first, 0, 0), buffers: [own.placed, chosen.numbers] })
	} else {
		// a whole city's map has every pane already
	}
	return draws
}

// the plants of a city that stand still: every one, as chosen_casters takes them. Kept after the first time
function plants_of(city) {
	const { record, numbers, forms } = city
	const lists = record.parts.map(() => [])
	for (const { always } of record.squares) {
		if (always !== undefined) {
			for (let number = always[0]; number < always[0] + always[1]; number += 1) {
				const part = numbers[number * PLACED_NUMBERS + 5] >>> 16
				lists[forms.distant_from[part] > 0 ? forms.distant[part] : forms.afar[part]].push(number)
			}
		} else {
			// no plant there
		}
	}
	const chosen = lists.flat()
	const parts = []
	let first = 0
	lists.forEach(function keep_list(list, part) {
		if (list.length > 0) {
			parts.push({ part, first, count: list.length })
			first += list.length
		} else {
			// none stands here
		}
	})
	return { numbers: buffer(new Uint32Array(chosen.length > 0 ? chosen : [0])), parts, panes: { first: 0, count: 0 }, own: new Set() }
}

// the shadow maps of whole cities, drawn once: each city into its own, and into those of its neighbours. All at once for the first
// picture, one a frame when a city comes while one drives
function draw_far_maps(world, seen, choice, all) {
	for (const city of world.cities.filter((one) => one.gpu !== undefined && one.gpu.far.asked !== true)) {
		city.gpu.far.asked = true
		for (const other of world.cities.filter((one) => one.gpu !== undefined)) {
			world.waiting.push({ map_of: city, casts: other })
			if (other !== city && other.gpu.far.asked === true) {
				world.waiting.push({ map_of: other, casts: city })
			} else {
				// itself, or it will ask for its own
			}
		}
	}
	const passing = []
	let next = world.waiting.shift()
	while (next !== undefined) {
		const { map_of, casts } = next
		const { far } = map_of.gpu
		if (far.plain === false && casts.gpu !== undefined) {
			const draws = caster_draws(world, casts, seen, far.light, undefined)
			const uniforms = frame_of(world, casts, seen, far.light)
			if (all.plants) {
				const plants = plants_of(casts)
				passing.push(plants.numbers)
				draws.push(...chosen_casters(world, casts, uniforms, plants, true))
			} else {
				draws.push(...chosen_casters(world, casts, uniforms, choice.of.get(casts), true))
			}
			pass(far.map, draws, undefined)
		} else {
			// everything there is sunny
		}
		next = all.at_once ? world.waiting.shift() : undefined
	}
	for (const numbers of passing) {
		buffer_close(numbers)
	}
}

// the shadow map round the eye: what every city and the caller's own pieces throw there
function draw_near_map(world, seen, choice, frames_wanted, moving) {
	const { gpu } = world
	gpu.near.light = light_view(seen.middle, NEAR_HALF, world.detail.near_texels, BEHIND, BELOW)
	const draws = []
	const frames = new Map()
	for (const [city, chosen] of choice.of.entries()) {
		const uniforms = frame_of(world, city, seen, gpu.near.light)
		frames.set(city, uniforms)
		draws.push(...caster_draws(world, city, seen, gpu.near.light, chosen), ...chosen_casters(world, city, uniforms, chosen, false))
	}
	const frame = frames.get(frames_wanted)
	for (const piece of (seen.pieces ?? []).filter((one) => one.kind === "piece" && one.casts !== false && (one.shown ?? 1) >= 0.5)) {
		draws.push({ pipeline: gpu.piece_caster, vertices: piece.vertices, indices: piece.indices, count: piece.count, uniforms: piece_frame(frame, piece, undefined) })
	}
	draws.push(...stood_draws(world, (seen.stood ?? []).filter((one) => one.shown >= 0.5), frames, true))
	if (moving !== undefined) {
		draws.push(...mover_draws(world, moving, frames, frames_wanted, true).solid)
	} else {
		// nothing drives
	}
	pass(gpu.near.map, draws, [0, 0, 0, 1])
}

// the way back from the screen to the world's directions, for the sky
function screen_to_way(seen, flipped) {
	const high = Math.tan(seen.field / 2)
	const wide = high * seen.aspect * (flipped ? -1 : 1)
	const { right, up, forward } = seen
	return new Float32Array([right[0] * wide, right[1] * wide, right[2] * wide, 0, up[0] * high, up[1] * high, up[2] * high, 0, forward[0], forward[1], forward[2], 0, 0, 0, 0, 1])
}

// a picture left for right
function flip(view) {
	for (let column = 0; column < 4; column += 1) {
		view[column * 4] = -view[column * 4]
	}
	return view
}

// the maps and the light every shader of a city reads
function images_of(world, city) {
	const { light, side } = city.gpu
	return [world.gpu.near.map, city.gpu.far.map, light, side]
}

// how much light a city's air holds at a place, 0 to 3; outside its box as at the box's edge
function light_in(city, place) {
	const { light } = city
	const at = [0, 1, 2].map((axis) => Math.max(0, Math.min(light.cells[axis] - 1, Math.round((place[axis] - light.from[axis]) / light.cell[axis]))))
	const row = Math.floor(at[1] / light.across)
	const share = light.dim[(row * light.cells[2] + at[2]) * light.width + (at[1] - row * light.across) * light.cells[0] + at[0]] / 255
	return share * share * 3
}

// the city whose light in the air a place lies in. A stretch's box is far wider than the stretch, and where the stretch is not an
// open place's light fills it (bake_light.py): of several boxes round a place it is that of the city that draws the place's square,
// else the darkest, the one that was worked out there.
// Where no box is, the nearest city; none when no city is on the graphics chip yet
function city_at(world, place) {
	let best
	let least = Infinity
	const here = square_number(place[0], place[2])
	for (const city of world.cities.filter((one) => one.gpu !== undefined)) {
		const { from, cell, cells, everywhere } = city.light
		const inside = everywhere ? -1000000 : Math.min(...[0, 2].map((axis) => Math.min(place[axis] - from[axis], from[axis] + cell[axis] * (cells[axis] - 1) - place[axis])))
		const measure = inside >= 0 ? (city.stands_for.has(here) ? -1 : light_in(city, place)) : 10 - inside
		if (measure < least) {
			best = city
			least = measure
		} else {
			// another knows the place better
		}
	}
	return best
}

// the ground's shade under what stands by itself on it, cars and benches: [wide, deep] metres of each part, 0 for all else
function footprints_of(city) {
	const { record, parts } = city
	const corners = new Float32Array(parts.buffer, parts.byteOffset, record.part_corners * PART_CORNER_NUMBERS)
	const triangles = new Uint32Array(parts.buffer, parts.byteOffset + record.part_triangles_from, (parts.byteLength - record.part_triangles_from) / 4)
	return record.parts.map(function footprint_of(part) {
		const print = [0, 0]
		if (part.name.startsWith("traffic ") && part.shows === "near") {
			const [first, count] = part.triangles
			for (let index = first * 3; index < (first + count) * 3; index += 1) {
				const at = triangles[index] * PART_CORNER_NUMBERS
				print[0] = Math.max(print[0], 2 * Math.abs(corners[at] + corners[at + 1]))
				print[1] = Math.max(print[1], 2 * Math.abs(corners[at + 5] + corners[at + 6]))
			}
		} else {
			// its own shadow is enough
		}
		return print
	})
}

// the draws of one city in the picture: { solid (its things), ground (its squares' faces: { away, draw }), later (laid over it) }
function city_draws(world, city, seen, view, uniforms, chosen, kind) {
	const { gpu } = world
	const { record } = city
	const own = city.gpu
	const images = images_of(world, city)
	const sides = sides_of(view)
	const solid = []
	const ground = []
	const later = []
	const in_view = record.squares.map((square, index) => ({ square, index, away: box_away(square, seen.eye) })).filter(({ square, index, away }) => away < kind.sight && city.plain.squares.has(index) === false && box_seen(sides, square, 0)).sort((one, other) => one.away - other.away)
	for (const { part, first, count } of chosen.parts) {
		const triangles = own.part_triangles[part]
		const model = record.parts[part]
		const reach = model.shows === "pane" ? kind.detailed : model.shows === "near" ? city.reaches[part] : model.shows === "letter" ? LETTER_LEAST : 0
		const fade = kind.fades && reach > 0 ? reach : 0
		const fades_from = fade > 0 && model.shows === "letter" ? -LETTER_TIMES * kind.things : fade * (1 - FADE)
		const drawn = { vertices: gpu.nothing, indices: triangles.triangles, count: triangles.count, instances: count, uniforms: frame_from(uniforms, first, fades_from, fade), images: [...images, own.twigs], buffers: [own.part_corners, own.placed, chosen.numbers] }
		solid.push({ ...drawn, pipeline: model.leafy === true ? gpu.leaves : model.shows === "inside" ? gpu.goods : gpu.parts })
		if (model.look !== undefined && model.look[0] === SHOP) {
			later.push({ ...drawn, pipeline: gpu.shop_glass })
		} else {
			// no shop window
		}
		const print = city.footprints[part]
		if (kind.alone === false && Math.min(print[0], print[1]) > 1.2) {
			const shade = frame_from(uniforms, first, print[0], print[1])
			later.push({ pipeline: gpu.under, vertices: gpu.nothing, count: 54, instances: count, uniforms: shade, buffers: [own.placed, chosen.numbers] })
		} else {
			// nothing stands on the ground there
		}
	}
	for (const { away, draw } of pictured_draws(world, city, seen, sides, uniforms, images, kind)) {
		if (kind.alone) {
			solid.push(draw)
		} else {
			ground.push({ away, draw })
		}
	}
	const close_frame = frame_from(uniforms, 0, kind.close * (1 - FADE), kind.close)
	for (const { index, away } of in_view) {
		const faces = own.squares[index]
		for (const { triangles, count, fades } of faces === undefined ? [] : drawn_levels(faces, away, kind)) {
			// the last metres of its smallest faces thin out dot by dot, so none of them comes or goes at once
			const draw = { pipeline: fades ? gpu.fading_faces : gpu.faces, uniforms: fades ? close_frame : uniforms, vertices: gpu.nothing, indices: triangles, count, images, buffers: [faces.corners] }
			if (kind.alone) {
				// one pack alone is never too many: drawn in the order it always was, to the last dot the same
				solid.push(draw)
			} else {
				ground.push({ away, draw })
			}
		}
	}
	if (chosen.panes.count > 0) {
		const fade = kind.fades ? kind.detailed : 0
		solid.push({ pipeline: kind.fades ? gpu.fading_panes : gpu.panes, vertices: gpu.nothing, count: 6, instances: chosen.panes.count, uniforms: pane_frame(uniforms, chosen.panes.first, fade, kind), images, buffers: [own.placed, chosen.numbers, own.looks] })
	} else {
		// every window near is drawn whole
	}
	const hidden = world.hidden_from.get(city)
	for (const [first, count] of pane_runs(in_view.filter(({ square, index }) => chosen.own.has(index) === false && (hidden.size === 0 || hidden.has(square_number(0.5 * (square.low[0] + square.high[0]), 0.5 * (square.low[2] + square.high[2]))) === false)).map(({ square }) => square))) {
		solid.push({ pipeline: gpu.panes, vertices: gpu.nothing, count: 6, instances: count, uniforms: pane_frame(uniforms, first, 0, kind), images, buffers: [own.placed, own.every, own.looks] })
	}
	return { solid, ground, later }
}

// the draws of a frame, once every city is on the GPU
function draws_of(world, seen, kind, name) {
	const { gpu } = world
	const { mirror, alone } = kind
	const view = camera({ eye: seen.eye, center: [0, 1, 2].map((axis) => seen.eye[axis] + seen.forward[axis]), up: seen.up, field: seen.field, aspect: seen.aspect, near: seen.near ?? 0.5, far: 2500 })
	if (mirror) {
		// it looks from where the main view did
	} else {
		look_afar(world, seen.eye)
	}
	for (const city of world.cities.filter((one) => one.gpu !== undefined && one.cut === false)) {
		cut_city(world, city)
	}
	const choice = chosen_from(world, name, seen, view, kind)
	const around = city_at(world, seen.eye)
	const moving = movers_on_gpu(world, seen, name)
	const pieces = seen.pieces ?? []
	const has_inside = pieces.some((piece) => piece.inside === true)
	const from_eye = view_from_eye(seen, seen.near ?? 0.5, 2500)
	if (has_inside) {
		halved(from_eye)
	} else {
		// all of the depth is the city's
	}
	if (mirror) {
		flip(view)
		flip(from_eye)
	} else {
		const first = gpu.near.drawn === false
		draw_far_maps(world, seen, choice, { at_once: first || alone, plants: alone === false })
		draw_near_map(world, seen, choice, around, moving)
		gpu.near.drawn = true
	}
	const frames = new Map()
	const solid = []
	const ground = []
	const later = []
	for (const [city, chosen] of choice.of.entries()) {
		const uniforms = frame_of(world, city, seen, from_eye)
		frames.set(city, uniforms)
		const own = city_draws(world, city, seen, view, uniforms, chosen, kind)
		solid.push(...own.solid)
		ground.push(...own.ground)
		later.push(...own.later)
	}
	const uniforms = frames.get(around)
	const images = images_of(world, around)
	const close = has_inside ? close_view(seen) : undefined
	const own_draw = (piece) => ({ pipeline: gpu[piece.kind], vertices: piece.vertices, indices: piece.indices, count: piece.count, uniforms: piece_frame(uniforms, piece, close), images: piece.kind === "picture" ? piece.images : [...images, ...(piece.images ?? [])] })
	const draws = [...pieces.filter((one) => one.inside === true && one.kind !== "blot" && one.kind !== "glass").map(own_draw), ...solid]
	draws.push(...pieces.filter((one) => one.inside !== true && one.kind !== "blot" && one.kind !== "glass").map(own_draw))
	draws.push(...stood_draws(world, seen.stood ?? [], frames, false))
	const driving = moving === undefined ? { solid: [], later: [] } : mover_draws(world, moving, frames, around, false)
	draws.push(...driving.solid)
	const last = [
		{ pipeline: gpu.sky, vertices: gpu.nothing, count: 3, uniforms: frame_of(world, around, seen, screen_to_way(seen, mirror)), images },
		...later,
		...driving.later,
		...pieces.filter((one) => one.kind === "blot").map(own_draw),
		...pieces.filter((one) => one.kind === "glass").map(own_draw),
	]
	// the nearest first; when there are more than can be drawn, the farthest are left out
	const nearest = ground.sort((one, other) => one.away - other.away).slice(0, Math.max(0, MOST_DRAWS - 1 - last.length - draws.length)).map((one) => one.draw)
	return [far_away(), ...draws, ...nearest, ...last]
}

// the view the shaders draw with: places told from the eye. A place some thousand metres from the city's middle, turned into the
// picture as it is, comes out a centimetre or two nearer or farther than it is, each corner otherwise, since the graphics chip
// counts with seven figures: a bus stop's timetable then showed in stripes through its own frame. The eye taken away first
// leaves small numbers, exact to a quarter of a millimetre. near and far exchanged: the nearest is 1, the farthest 0 (nearest_shown)
function view_from_eye(seen, near, far) {
	return camera({ eye: [0, 0, 0], center: seen.forward, up: seen.up, field: seen.field, aspect: seen.aspect, near: far, far: near })
}

// the view of what is inside the car: from a few centimetres on, all of it nearer than anything outside. It takes the nearer half of the
// depth, what is outside the other
function close_view(seen) {
	const view = halved(view_from_eye(seen, INSIDE_NEAR, INSIDE_FAR))
	for (let column = 0; column < 4; column += 1) {
		view[column * 4 + 2] += 0.5 * view[column * 4 + 3]
	}
	return view
}

function halved(view) {
	for (let column = 0; column < 4; column += 1) {
		view[column * 4 + 2] *= 0.5
	}
	return view
}

export function see_world(world, seen) {
	// a world just made has everything at its first picture; a city that joins later comes ready (ready_city)
	for (const city of world.cities.filter((one) => one.gpu === undefined)) {
		let more = true
		while (more) {
			more = ready_city(world, city)
		}
	}
	const mirror = seen.as !== undefined && seen.as.startsWith("mirror")
	return world.cities.length > 0 ? draws_of(world, seen, mirror ? world.kinds.mirror : world.kinds.driven, seen.as ?? "main") : []
}

// ---------------------------------------------------------------------------
// The light a camera is set for
// ---------------------------------------------------------------------------

// how much light is in the air at a place: its mean brightness, 0 to 3 (the light's cells as the shader reads them)
export function light_at(city_or_world, place) {
	const city = city_or_world.cities === undefined ? city_or_world : city_at(city_or_world, place) ?? city_or_world.cities[0]
	return city === undefined ? 0.5 : light_in(city, place)
}

// what the eye settles at in that much light: a dark lane is lifted, not all the way, so it still looks darker than a square
export function exposure_at(light) {
	return 0.46 / Math.pow(Math.max(light, 0.05), 0.72)
}
