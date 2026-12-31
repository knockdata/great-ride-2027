// game/drive/scene.js — the road as it is seen: the city through the windscreen from the driver's seat, the car round it with its instruments and
// mirrors; or the car in the city, seen from outside (views.js).
//
//   prepare_drive()                            the car's programs begin to be compiled, while the rest is fetched
//   use_seat(bytes), use_world(world)          the inside of the car (assets/models/seat.bin), and the city (game/city/world.js)
//   draw_drive(canvas, box, state, shown)      box: { x, y, width, height }; state: drive.js; shown: { since (seconds the state is old),
//                                              below (the share of the picture's height the buttons take at the bottom), pixels (the share
//                                              of its detail's pixels the device keeps up with: city/detail.js), traffic (the other
//                                              vehicles and the traffic lights: traffic.js traffic_start), view (a name of views.js VIEWS),
//                                              movement (how much of the car's shaking the driver's view shows, 0 to 1: comfort.js), road
//                                              (road.js: the walls that keep an outside camera nearer), row (from outside: the share of the
//                                              picture's height under the row of instruments), room (where the map stands), map (whether it is
//                                              shown), guide, way (the directions: guide.js) }
//   stalk_touched(x, y)                        whether the indicator's stalk stands near there (points of draw_drive's box), beside the
//                                              steering wheel and no part of it
//   map_touched(x, y)                          whether the map does
//
// A frame, in this order: every second frame what is behind the car, small, one picture for all three mirrors; the city ahead with the
// bonnet, the door mirrors and the wipers; and over that picture the inside of the car with its instruments (seat_shader.js,
// seat_instruments.js). From outside it is one picture: the city with the car in it, and the speed and the engine's turns in a row at its
// foot.
import { target, target_close, texture, pipeline, pass, buffer } from "lib/ui/gpu.js"
import { camera, multiply, identity, translation, rotation_x, rotation_y, rotation_z } from "lib/ui/matrix.js"
import { translate } from "lib/language.js"
import { see_world, movers_missing, light_at, exposure_at, far_away, SUN } from "game/city/city.js"
import { movers_of, street_drawn } from "game/traffic/traffic.js"
import { WALKER_MODEL, COMPANY_MODEL } from "game/traffic/walkers.js"
import { RIDER_MODEL } from "game/road/traffic_kinds.js"
import { read_seat, seat_on_gpu } from "game/drive/seat_model.js"
import { CABIN_SHADER, OUTSIDE_SHADER, BACKDROP_SHADER, GLASS_SHADER, PANES_SHADER, MASK_SHADER, SEAL_SHADER } from "game/drive/seat_shader.js"
import { MARKS_SHADER, instruments_on_gpu, instrument_marks, row_marks, marks_draw, ROW_HIGH } from "game/drive/seat_instruments.js"
import { follow_view, view_space, view_eyes } from "game/drive/views.js"
import { calm_step } from "game/car/comfort.js"
import { turned, moved, turned_back, mixed, turned_by } from "game/road/space.js"
import { draw_guide } from "game/drive/guide_sign.js"
import { map_marks, HALF } from "game/drive/seat_map.js"
import { draw_compass } from "game/drive/compass_band.js"
import { glass_words } from "game/drive/words.js"

const RADIANS = Math.PI / 180
// how much the eyes take in, upright
const FIELD = 52
// they see at least this much across (degrees)
const ALONE_WIDE = 70
// the foot of the instruments, with the temperature and the fuel, lies this share of the picture's height behind the buttons:
// the speed and the engine's turns are what one looks at, and stand right on them. Of the roof's edge no more shows than this share
const BEHIND_BUTTONS = 0.056
const ROOF_SHOWN = 0.037
// the steering wheel in the picture turns about as far as the phone in the hands, never further than this (degrees): a real one goes
// round once and more, and its spokes would lie over the speed in every turn. The first are how far the car's wheel turns for most of it
const WHEEL_SHOWN = 45
const WHEEL_SOON = 70
// from outside the instruments are a row that hangs so far before the camera, metres
const ROW_AWAY = 0.7275
// the map beside the steering wheel (seat_map.js): so far ahead of the eyes, so far under their level and how wide it is at most, as shares of
// that way (metres). It takes the room between the wheel's rim and the gas pedal
const TABLET_AHEAD = 0.53
const TABLET_DOWN = 0.3147
const TABLET_WIDE = 0.381
const RIM_ACROSS = 0.369
// the road is seen through the map: its ground covers so much of it
const MAP_THROUGH = 0.55
// the driver's own car as the others are drawn, in its paint
const OWN_CAR = "traffic vinge"
// it has its own colours
const OWN_PAINT = [[255, 255, 255], [255, 255, 255], [255, 255, 255], [255, 255, 255]]
const OWN_WHEEL = 0.36
// the indicator stalk's own part that is seen beside the wheel, from the rim to its end, in the wheel's space (make_seat.py), metres; a thumb takes it
// from this far beside it, points
const STALK_SEEN = [[-0.196, 0.051, -0.056], [-0.225, 0.059, -0.052]]
const STALK_REACH = 44
// the wipers lie at rest on the glass: where each turns, across it and up from its foot (metres), and its angle there (degrees; make_seat.py)
const WIPERS = [{ across: -0.6, up: -0.012 }, { across: 0.02, up: -0.012 }]
const WIPER_RESTS = 2.2
// the eyes stand this far before the neck they turn about
const NECK = 0.09
// the city is drawn from this far before the eyes on. The car's own outer parts come no nearer than 0.48 m; and the nearer it
// begins, the coarser depth is far away: from 0.12 m on, the panes of a house 240 m off sank into their wall
const NEAR = 0.4
const INSIDE_NEAR = 0.05
// the city's sharp shadows lie round a place this far ahead, metres
const NEAR_MIDDLE = 18
// what is behind the car, for the mirrors: where it is seen from (car space), how wide and how high
const BEHIND_FROM = [0, 1.22, 1.75]
const BEHIND_WIDTH = 832
const BEHIND_HEIGHT = 256
const BEHIND_HIGH = Math.tan(15 * RADIANS)
const SUN_LIGHT = [4.6, 4.2, 3.6]
const SKY_LIGHT = [0.80, 0.96, 1.25]
const SEAT_NUMBERS = 76
// states further apart than this are a new start, seconds
const JUMP_SECONDS = 0.5
const EXPOSURE_SECONDS = 0.7
const NEEDLE_SECONDS = 0.09
// how long a word about the driving stays, coming and going in FADE
const SAID_SECONDS = 2.2
const FADE = 0.4

const art = { seat: undefined, world: undefined }
let gpu

export function use_world(world) {
	art.world = world
}

let pipelines

function seat_pipelines() {
	const behind_all = { depth_write: false, depth_test: "always" }
	return {
		instruments: instruments_on_gpu(),
		cabin: pipeline(CABIN_SHADER, "seat_vertex", "cabin_fragment", {}),
		// among the city, whose nearest is 1 and farthest 0 (city.js nearest_shown)
		outside: pipeline(OUTSIDE_SHADER, "seat_vertex", "outside_fragment", { depth_test: "greater" }),
		wiper: pipeline(OUTSIDE_SHADER, "wiper_vertex", "outside_fragment", { depth_test: "greater" }),
		backdrop: pipeline(BACKDROP_SHADER, "whole_vertex", "backdrop_fragment", behind_all),
		windscreen: pipeline(GLASS_SHADER, "glass_vertex", "glass_fragment", behind_all),
		panes: pipeline(PANES_SHADER, "panes_vertex", "panes_fragment", behind_all),
		seal: pipeline(SEAL_SHADER, "seat_vertex", "seal_fragment", { ...behind_all, blend: "premultiplied" }),
		mask: pipeline(MASK_SHADER, "mask_vertex", "mask_fragment", { depth_test: "greater" }),
	}
}

export function prepare_drive() {
	pipelines ??= seat_pipelines()
}

export function use_seat(bytes) {
	art.seat = read_seat(bytes)
}

function make_gpu() {
	prepare_drive()
	return {
		...pipelines,
		seat: seat_on_gpu(art.seat),
		nothing: buffer(new Float32Array(4)),
		behind: target(BEHIND_WIDTH, BEHIND_HEIGHT, {}),
		// a shadow map with nothing in it, until the city has one
		no_shadow: target(4, 4, { depth_only: true }),
		city: undefined,
		inside: undefined,
		width: 0,
		height: 0,
		// where the indicator's stalk stands at rest in the last picture, on a box so large (stalk_touched)
		stalks: undefined,
		box: undefined,
		// how the eyes rest (rest_of), and the camera outside the car (views.js)
		rest: undefined,
		camera: undefined,
		frame: 0,
		exposure: undefined,
		// how the car moves now, from the last two states: { state, speed_change, turning }
		motion: undefined,
		needles: undefined,
		drawn_at: undefined,
		engine: "off",
		engine_at: -99,
	}
}

function sized_targets(width, height) {
	if (gpu.width !== width || gpu.height !== height) {
		if (gpu.city !== undefined) {
			target_close(gpu.city)
			target_close(gpu.inside)
		} else {
			// the first
		}
		gpu.city = target(width, height, {})
		gpu.inside = target(width, height, {})
		gpu.width = width
		gpu.height = height
	} else {
		// the same size
	}
}

// how fast the car's speed, heading and eyes change, from the last two states that differ
function follow_motion(state) {
	const last = gpu.motion?.state
	if (last === undefined || Math.abs(state.time - last.time) > JUMP_SECONDS || state.time < last.time) {
		gpu.motion = { state, speed_change: 0, turning: 0, wheel: 0, look: 0, look_up: 0, climb: 0 }
	} else if (state.time > last.time) {
		const step = state.time - last.time
		const rate = (name) => (state[name] - last[name]) / step
		gpu.motion = {
			state,
			// what the driver's head feels, not each knock of the engine
			speed_change: mixed(gpu.motion.speed_change, Math.max(-9, Math.min(5, rate("speed"))), 1 - Math.exp(-step / 0.12)),
			turning: turned_by(last.heading, state.heading) / step, wheel: rate("wheel"), look: rate("look"), look_up: rate("look_up"),
			climb: (state.place[1] - last.place[1]) / step,
		}
	} else {
		// the same state once more
	}
}

// where all stands now: the state, since seconds later
function moment_of(state, since) {
	const motion = gpu.motion
	const heading = state.heading + motion.turning * since
	const way = heading * RADIANS
	const far = state.speed * since
	return {
		time: state.time + since,
		place: [state.place[0] + Math.sin(way) * far, state.place[1] + motion.climb * since, state.place[2] - Math.cos(way) * far],
		heading,
		wheel: state.wheel + motion.wheel * since,
		look: state.look + motion.look * since,
		look_up: state.look_up + motion.look_up * since,
	}
}

// the car in the world, as calm as its view (comfort.js)
function car_matrix(moment, calm) {
	return multiply(translation(moment.place[0], calm.height, moment.place[2]), multiply(rotation_y(-moment.heading * RADIANS), multiply(rotation_x(calm.pitch * RADIANS), rotation_z(-calm.roll * RADIANS))))
}

// how the eyes rest: { field (degrees, upright), down (degrees) }: the instruments stand on the buttons, whatever the screen's shape
function rest_of(aspect, below) {
	const { eye, screen, roof } = art.seat.record
	const field = Math.max(FIELD, 2 * Math.atan(Math.tan(ALONE_WIDE / 2 * RADIANS) / aspect) / RADIANS)
	const [foot_up, foot_ahead] = [1, 2].map((axis) => screen.middle[axis] - screen.up[axis] * screen.size[1] / 2)
	const under = Math.atan2(eye[1] - foot_up, eye[2] - foot_ahead) / RADIANS
	const over = Math.atan2(roof[1] - eye[1], eye[2] - roof[2]) / RADIANS
	// how far from the picture's middle a place lies that is so large a share of its height from the edge, degrees
	const from_middle = (share) => Math.atan((1 - 2 * share) * Math.tan(field / 2 * RADIANS)) / RADIANS
	return { field, down: Math.max(under - from_middle(below - BEHIND_BUTTONS), from_middle(ROOF_SHOWN) - over) }
}

// where the map stands before the resting eyes, shares of the way ahead: { across, down, wide, tall }. room: what it has there (app.jsx
// places_alone); it takes the way from the wheel's rim to the gas pedal and begins as high as the pedal
function map_place(aspect, room) {
	const shape = HALF[1] / HALF[0]
	const upright = Math.tan(gpu.rest.field / 2 * RADIANS)
	// what lies as low as the screen is a little nearer than what is straight before the eyes
	const to = (2 * room.right - 1) * upright * aspect * map_near()
	const wide = Math.min(TABLET_WIDE, to - RIM_ACROSS)
	const foot = TABLET_DOWN + wide * shape / 2
	const top = Math.min(TABLET_DOWN - wide * shape / 2, Math.tan(gpu.rest.down * RADIANS + Math.atan((2 * room.top - 1) * upright)))
	return { across: to - wide / 2, down: (top + foot) / 2, wide, tall: foot - top }
}

// how far a place as low as the map is along the resting eyes' way, a share of the way ahead
function map_near() {
	return Math.cos(gpu.rest.down * RADIANS) + TABLET_DOWN * Math.sin(gpu.rest.down * RADIANS)
}

// the map lying on a plate: middle, right and up (each one metre long there); wide and tall in metres there, half its glass in millimetres.
// The road is seen through it
function map_draw(moment, state, shown, { middle, right, up, wide, tall, half }, view, over) {
	const plate = { middle, right: right.map((value) => value * wide * 500 / half[0]), up: up.map((value) => value * tall * 500 / half[1]) }
	const corner = (side, end) => middle.map((value, axis) => value + right[axis] * side * wide / 2 + up[axis] * end * tall / 2)
	gpu.map = { view, corners: [corner(-1, 1), corner(1, -1)] }
	return marks_draw(gpu.instruments, map_marks(gpu.instruments, {
		place: moment.place, heading: moment.heading, speed: state.speed, street: state.street, engine: state.engine, road: shown.road,
		guide: shown.guide, way: shown.way, half, through: MAP_THROUGH,
	}), plate, view, over)
}

// the driver's eyes in the car: { eye, forward, right, up }
function eyes_of(moment, state) {
	const rest = art.seat.record.eye
	const time = moment.time
	// the head goes on when the car brakes, and is pressed back when it pulls away
	const nod = gpu.motion.speed_change * gpu.movement
	const running = state.engine === "running" ? 1 : state.engine === "starting" ? 2.5 : 0
	const age = time - state.bumped_at
	const knock = age >= 0 && age < 1.2 ? Math.max(-1.5, Math.min(1.5, state.bump)) * Math.exp(-age * 5) * Math.cos(age * 34) * gpu.movement : 0
	const fast = Math.min(1, Math.abs(state.speed) / 25) * gpu.movement
	const road = fast * (0.0009 * Math.sin(time * 23.1) + 0.0007 * Math.sin(time * 37.7 + 1.3))
	const shiver = running * gpu.movement * 0.00016 * Math.sin(time * 71)
	const turn = rotation_y(-moment.look * RADIANS)
	const lift = rotation_x((moment.look_up - gpu.rest.down + nod * 0.13 + knock * 0.25) * RADIANS)
	const head = multiply(turn, lift)
	const neck = [rest[0], rest[1] + road + shiver + knock * 0.010, rest[2] + NECK + Math.max(-0.03, Math.min(0.05, nod * 0.004))]
	const reach = turned(turn, [0, 0, -NECK])
	return {
		eye: [neck[0] + reach[0], neck[1] + reach[1] + Math.sin(moment.look_up * RADIANS) * 0.03, neck[2] + reach[2]],
		forward: turned(head, [0, 0, -1]), right: turned(head, [1, 0, 0]), up: turned(head, [0, 1, 0]),
	}
}

// the numbers of a draw in the seat's shaders (seat_shader.js SEAT)
function seat_uniforms(scene, view, part, wiper) {
	const numbers = new Float32Array(SEAT_NUMBERS)
	numbers.set(view, 0)
	numbers.set(part, 16)
	numbers.set(scene.shadow, 32)
	numbers.set([...scene.sun, 1], 48)
	numbers.set([...SUN_LIGHT, scene.exposure], 52)
	numbers.set([...scene.air, scene.time], 56)
	numbers.set([...scene.eyes.eye, 0], 60)
	numbers.set([...scene.up, 1 / 2048], 64)
	numbers.set([gpu.width, gpu.height, BEHIND_HIGH * BEHIND_WIDTH / BEHIND_HEIGHT, BEHIND_HIGH], 68)
	numbers.set(wiper ?? [0, 0, 0, 0], 72)
	return numbers
}

// a part of the car: how it is drawn, its own place in the car
function part_draw(name, how, uniforms, images) {
	const part = gpu.seat.parts[name]
	return { pipeline: how, vertices: gpu.seat.corners, indices: part.triangles, count: part.count, uniforms, images }
}

// the city seen from somewhere in the car, or in a camera's own space; options: { time, near, moving, as, movers, lamps,
// middle (what the sharp shadows lie round; left out: a place ahead) }
function city_draws(space, eyes, field, aspect, options) {
	const eye = moved(space, eyes.eye)
	const forward = turned(space, eyes.forward)
	return see_world(art.world, { middle: [0, 1, 2].map((axis) => eye[axis] + forward[axis] * NEAR_MIDDLE), ...options, eye, forward, right: turned(space, eyes.right), up: turned(space, eyes.up), field, aspect, exposure: gpu.exposure })
}

// how finely this device draws (city/detail.js)
function detail() {
	return art.world.detail
}

// a city none of whose packs could be read has nothing on the GPU: the sky alone
function has_city() {
	return art.world.cities.length > 0
}

function follow_light(car, delta) {
	const wanted = exposure_at(light_at(art.world, moved(car, [0, 2, -10])))
	gpu.exposure = gpu.exposure === undefined ? wanted : mixed(gpu.exposure, wanted, 1 - Math.exp(-delta / EXPOSURE_SECONDS))
}

// the needles go after what they show; when the engine is started they once go all the way and back, as in a real car
function follow_needles(state, time, delta) {
	if (state.engine !== gpu.engine) {
		gpu.engine_at = state.engine === "starting" ? time : gpu.engine_at
		gpu.engine = state.engine
	} else {
		// as it was
	}
	const age = time - gpu.engine_at
	const swing = age >= 0 && age < 1.3 ? Math.sin(age / 1.3 * Math.PI) ** 0.8 : 0
	const on = state.engine === "off" ? 0 : 1
	const wanted = { turns: Math.max(state.turns, swing * 7000), speed: Math.max(Math.abs(state.speed) * 3.6, swing * 220), temperature: mixed(40, state.temperature, on), fuel: state.fuel * on }
	if (gpu.needles === undefined || delta > JUMP_SECONDS) {
		gpu.needles = wanted
	} else {
		const share = 1 - Math.exp(-delta / NEEDLE_SECONDS)
		const slow = 1 - Math.exp(-delta / 0.5)
		gpu.needles = { turns: mixed(gpu.needles.turns, wanted.turns, share), speed: mixed(gpu.needles.speed, wanted.speed, share), temperature: mixed(gpu.needles.temperature, wanted.temperature, slow), fuel: mixed(gpu.needles.fuel, wanted.fuel, slow) }
	}
}

// the same view for the city and for the car's own inside: both must lie on each other to the pixel
function view_of(eyes, near, far) {
	return camera({ eye: eyes.eye, center: [0, 1, 2].map((axis) => eyes.eye[axis] + eyes.forward[axis]), up: eyes.up, field: gpu.rest.field * RADIANS, aspect: gpu.width / gpu.height, near, far })
}

// the driver's own car among the others, as traffic.js movers_of gives them
function own_car(moment, state) {
	return {
		part: OWN_CAR, number: 0, place: moment.place, heading: moment.heading, nose: state.pitch, colours: OWN_PAINT, rolled: gpu.rolled,
		lamps: { brake: state.brake > 0.03, signal: state.signal_lit === true ? state.signal : 0, front: false },
	}
}

// how far the wheel in the picture is turned, degrees (WHEEL_SHOWN)
function wheel_shown(wheel) {
	return Math.sign(wheel) * WHEEL_SHOWN * (1 - Math.exp(-Math.abs(wheel) / WHEEL_SOON))
}

// the picture from the driver's seat; renew: what is behind the car is drawn again for the mirrors
function seat_picture(moment, state, car, options, shown, renew) {
	const { time } = options
	const eyes = eyes_of(moment, state)
	const mean = light_at(art.world, moved(car, [0, 3, 0]))
	const scene = {
		eyes, time, exposure: gpu.exposure,
		sun: turned_back(car, SUN), up: turned_back(car, [0, 1, 0]),
		air: SKY_LIGHT.map((value) => value * mean),
		shadow: identity(),
	}
	let shadow_map = gpu.no_shadow
	let seen_city = [far_away()]
	if (has_city()) {
		seen_city = city_draws(car, eyes, gpu.rest.field * RADIANS, gpu.width / gpu.height, { ...options, near: NEAR })
		shadow_map = art.world.gpu.near.map
		scene.shadow = multiply(art.world.gpu.near.light, car)
		if (renew) {
			const back = { eye: BEHIND_FROM, forward: [0, 0, 1], right: [-1, 0, 0], up: [0, 1, 0] }
			pass(gpu.behind, city_draws(car, back, 30 * RADIANS, BEHIND_WIDTH / BEHIND_HEIGHT, { ...options, near: 0.5, as: "mirror" }), [0.5, 0.7, 0.9, 1])
		} else {
			// the mirrors keep the last one
		}
	} else {
		pass(gpu.behind, [], [0.5, 0.6, 0.7, 1])
	}
	const wheel = art.seat.record.wheel
	const still = identity()
	const city_view = view_of(eyes, 2500, NEAR)
	const [emptied, ...standing] = seen_city
	const maps = [shadow_map, texture(gpu.behind)]
	pass(gpu.city, [
		emptied,
		part_draw("mask", gpu.mask, seat_uniforms(scene, city_view, still), []),
		...standing,
		part_draw("outside", gpu.outside, seat_uniforms(scene, city_view, still), maps),
		...WIPERS.map(({ across, up }, number) => part_draw(`wiper_${number}`, gpu.wiper, seat_uniforms(scene, city_view, still, [across, up, WIPER_RESTS * RADIANS, 0]), maps)),
	], [0.62, 0.72, 0.82, 1])
	const inside_view = view_of(eyes, INSIDE_NEAR, 12)
	const uniforms = seat_uniforms(scene, inside_view, still)
	const column = multiply(translation(...wheel.middle), rotation_x(-wheel.lean * RADIANS))
	const steered = multiply(column, rotation_z(-wheel_shown(moment.wheel) * RADIANS))
	const signalled = multiply(column, rotation_z(state.signal * -5 * RADIANS))
	gpu.stalks = multiply(inside_view, column)
	const { eye, tablet } = art.seat.record
	const { across, down, wide, tall } = map_place(gpu.width / gpu.height, shown.room)
	const tablet_at = [eye[0] + across * TABLET_AHEAD, eye[1] - down * TABLET_AHEAD, eye[2] - TABLET_AHEAD]
	// its marks lie a little over the glass, towards the eyes
	const glass = { middle: [tablet_at[0], tablet_at[1] + 0.0002, tablet_at[2] + 0.0012], right: tablet.right, up: tablet.up, wide: wide * TABLET_AHEAD, tall: tall * TABLET_AHEAD }
	// as many millimetres as it has points on the screen
	const points = shown.room.high / (2 * Math.tan(gpu.rest.field / 2 * RADIANS) * map_near())
	glass.half = [wide * points / 2 / shown.room.millimetre, tall * points / 2 / shown.room.millimetre]
	const city_picture = texture(gpu.city)
	pass(gpu.inside, [
		{ pipeline: gpu.backdrop, vertices: gpu.nothing, count: 3, uniforms, images: [city_picture] },
		part_draw("panes", gpu.panes, uniforms, [city_picture]),
		part_draw("windscreen", gpu.windscreen, uniforms, [shadow_map, city_picture]),
		part_draw("seal", gpu.seal, uniforms, []),
		part_draw("wheel", gpu.cabin, seat_uniforms(scene, inside_view, steered), maps),
		part_draw("stalk_left", gpu.cabin, seat_uniforms(scene, inside_view, signalled), maps),
		part_draw("stalk_right", gpu.cabin, seat_uniforms(scene, inside_view, column), maps),
		part_draw("cabin", gpu.cabin, uniforms, maps),
		marks_draw(gpu.instruments, instrument_marks(gpu.instruments, state, gpu.needles), art.seat.record.screen, inside_view),
		...(shown.map ? [map_draw(moment, state, shown, glass, inside_view)] : []),
	], [0, 0, 0, 1])
	return gpu.inside
}

// the picture of a camera outside the car: the city with the car in it, the row of instruments at its foot
function outside_picture(moment, state, car, options, shown, delta) {
	gpu.camera = follow_view(gpu.camera, shown.view, moment, delta, shown)
	const hood = shown.view === "hood"
	const space = hood ? car : view_space(gpu.camera)
	const { field, ...eyes } = view_eyes(gpu.camera)
	const aspect = gpu.width / gpu.height
	let seen_city = []
	if (has_city()) {
		const movers = hood ? options.movers : [...(options.movers ?? []), own_car(moment, state)]
		const middle = hood ? undefined : moved(space, [0, 0, -NEAR_MIDDLE / 2])
		seen_city = city_draws(space, eyes, field * RADIANS, aspect, { ...options, movers, near: NEAR, ...(middle === undefined ? {} : { middle }) })
	} else {
		// the sky alone
	}
	// the row hangs before the camera, over everything: its own depth begins a little before it
	const high = 2 * Math.tan(FIELD / 2 * RADIANS) * ROW_AWAY
	const plate = { middle: [0, (shown.row - 0.5) * high + ROW_HIGH / 2, -ROW_AWAY], right: [1, 0, 0], up: [0, 1, 0] }
	const before = camera({ eye: [0, 0, 0], center: [0, 0, -1], up: [0, 1, 0], field: FIELD * RADIANS, aspect, near: ROW_AWAY * 0.8, far: ROW_AWAY * 1.5 })
	// the map fills its room beside the gas pedal
	const { left, right, top, foot, millimetre } = shown.room
	const points = shown.room.high / 2 / millimetre
	const glass = { right: [1, 0, 0], up: [0, 1, 0], middle: [((left + right) / 2 - 0.5) * high * aspect, (0.5 - (top + foot) / 2) * high, -ROW_AWAY], wide: (right - left) * high * aspect, tall: (foot - top) * high, half: [(right - left) * aspect * points, (foot - top) * points] }
	const over = [marks_draw(gpu.instruments, row_marks(gpu.instruments, state, gpu.needles), plate, before, true), ...(shown.map ? [map_draw(moment, state, shown, glass, before, true)] : [])]
	pass(gpu.city, [...seen_city, ...over], [0.62, 0.72, 0.82, 1])
	return gpu.city
}

function drive_picture(width, height, state, shown) {
	if (gpu === undefined) {
		gpu = make_gpu()
	} else {
		// made at the first draw
	}
	sized_targets(width, height)
	gpu.rest = rest_of(width / height, shown.below)
	gpu.map = undefined
	follow_motion(state)
	const moment = moment_of(state, shown.since)
	const time = moment.time
	const passed = gpu.drawn_at === undefined ? 0 : time - gpu.drawn_at
	const delta = passed < 0 ? 0 : passed
	gpu.drawn_at = time
	gpu.rolled = ((gpu.rolled ?? 0) + state.speed * delta / OWN_WHEEL) % (2 * Math.PI)
	gpu.movement = shown.movement
	gpu.calm = calm_step(passed < 0 ? undefined : gpu.calm, state.pitch, state.roll, moment.place[1], delta, gpu.movement)
	const car = car_matrix(moment, gpu.calm)
	follow_light(car, delta)
	follow_needles(state, time, delta)
	const way = moment.heading * RADIANS
	if (shown.traffic !== undefined && gpu.frame % 60 === 0) {
		// nobody walks or rides in a city whose packs have no models of them
		const missing = movers_missing(art.world, [WALKER_MODEL, COMPANY_MODEL, RIDER_MODEL])
		street_drawn(shown.traffic, { walkers: !missing.includes(WALKER_MODEL), all_walkers: !missing.includes(COMPANY_MODEL), riders: !missing.includes(RIDER_MODEL) })
	} else {
		// asked once a second
	}
	const driving = shown.traffic === undefined ? {} : movers_of(shown.traffic, shown.since)
	const options = { time, moving: [Math.sin(way) * state.speed, 0, -Math.cos(way) * state.speed], ...driving }
	gpu.frame += 1
	let drawn
	if (shown.view === "driver") {
		drawn = seat_picture(moment, state, car, options, shown, gpu.frame % detail().mirror === 1 || gpu.camera !== undefined || passed < 0 || passed > JUMP_SECONDS)
		gpu.camera = undefined
	} else {
		drawn = outside_picture(moment, state, car, options, shown, delta)
	}
	return drawn
}

// where a place is seen on the picture's box, points from its left and its top
function seen_at(view, place) {
	const [x, y, , w] = [0, 1, 2, 3].map((row) => view[row] * place[0] + view[4 + row] * place[1] + view[8 + row] * place[2] + view[12 + row])
	return [(0.5 + 0.5 * x / w) * gpu.box.width, (0.5 - 0.5 * y / w) * gpu.box.height]
}

export function stalk_touched(x, y) {
	let touched = false
	if (gpu?.stalks !== undefined && gpu.box !== undefined) {
		const [from, to] = STALK_SEEN.map((place) => seen_at(gpu.stalks, place))
		const [way_x, way_y] = [to[0] - from[0], to[1] - from[1]]
		const share = ((x - from[0]) * way_x + (y - from[1]) * way_y) / Math.max(1, way_x * way_x + way_y * way_y)
		const away = Math.hypot(x - from[0] - way_x * Math.min(1, share), y - from[1] - way_y * Math.min(1, share))
		// before the stalk's beginning is the steering wheel's rim
		touched = share >= 0 && away < STALK_REACH
	} else {
		// nothing is drawn yet
	}
	return touched
}

// whether a finger at x, y (points) is on the map
export function map_touched(x, y) {
	let on_it = false
	if (gpu?.map !== undefined) {
		const [from, to] = gpu.map.corners.map((corner) => seen_at(gpu.map.view, corner))
		on_it = x >= from[0] && x <= to[0] && y >= from[1] && y <= to[1]
	} else {
		// the map is not shown
	}
	return on_it
}

// how much of a word that began so long ago shows
function word_shown(age, seconds) {
	return age < 0 || age > seconds ? 0 : Math.min(1, age / FADE, (seconds - age) / FADE)
}

function quiet_words(canvas, box, words, y, size, color, shown) {
	glass_words(canvas, words, box.x + box.width / 2, y, { size, weight: 600, align: "center" }, color, shown)
}

// what is said about how a turn was made
function said_words(said) {
	return said === "good" ? translate("Good") : said === "no look" ? translate("Look First") : said === "no signal" ? translate("Signal First") : ""
}

// they stand in the sky, under what stands there already (under: points from the top)
function draw_words(canvas, box, state, time, under) {
	const size = Math.max(17, box.height * 0.03)
	const y = box.y + Math.max(box.height * 0.13, under + size)
	const said = said_words(state.habits.said)
	const said_shown = said === "" ? 0 : word_shown(time - state.habits.at, SAID_SECONDS)
	if (state.engine === "off") {
		quiet_words(canvas, box, translate("Press Start"), y, size * 1.15, "255, 255, 255", 0.75 + 0.25 * Math.sin(time * 3))
	} else if (state.gear === "P" && state.gas > 0.1) {
		// the engine only turns faster
		quiet_words(canvas, box, translate("Choose D"), y, size * 1.15, "255, 255, 255", 0.75 + 0.25 * Math.sin(time * 3))
	} else if (said_shown > 0) {
		quiet_words(canvas, box, said, y, size * 1.1, state.habits.said === "good" ? "120, 240, 160" : "255, 205, 110", said_shown)
	} else {
		// nothing to say
	}
}

export function draw_drive(canvas, box, state, shown) {
	if (art.seat !== undefined) {
		const ratio = Math.min(canvas.pixel_ratio ?? 1, Math.sqrt(detail().pixels * shown.pixels / Math.max(1, box.width * box.height)))
		const drawn = drive_picture(Math.max(1, Math.round(box.width * ratio)), Math.max(1, Math.round(box.height * ratio)), state, shown)
		gpu.box = { width: box.width, height: box.height }
		canvas.image(texture(drawn), { x: box.x, y: box.y, width: box.width, height: box.height })
		// the map says what is next, while it is shown
		const told = shown.guide === undefined || shown.map ? 0 : draw_guide(canvas, box, shown.guide, false)
		const under = draw_compass(canvas, box, moment_of(state, shown.since).heading, told, true)
		draw_words(canvas, box, state, state.time + shown.since, under)
	} else {
		canvas.rect(box.x, box.y, box.width, box.height, { fill: "#101214" })
	}
}
