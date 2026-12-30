// game/drive/app.jsx — a round trip through Stockholm, driven. First the map of it, all that is read before a start is tapped; then what the
// drive needs round that start, with a card before the map that tells how far it is; the rest of the city comes while one drives.
// A phone in both hands is the car's wheel, pedals and stalk (hands.js, panel.jsx), on a computer the keyboard is (keys.js), or in the Mac's
// and the Windows app a real steering wheel (steering_wheel.js).
//
// The road's frame brings the game up to now before it is drawn, so the car moves with the screen's frames, in steps of STEP seconds
// whatever its pace, the rest carried over and told to the picture (since). A page that is hidden holds the drive still.
// ?detail=lean, middle or full: how finely the city is drawn (game/city/detail.js); left out: as this device can.
import "game/drive/app.css"
import { Show, ref, computed, untrack } from "lib/ui/ui.js"
import { mount, safe_area } from "lib/ui/app.js"
import { all_made } from "lib/ui/gpu.js"
import { translate } from "lib/language.js"
import { held as hand_held, taken as hand_taken, refused, awake, knock } from "game/controls/hand.js"
import { drive_keys } from "game/controls/keys.js"
import { steering_wheel, steered, wheel_words } from "game/controls/steering_wheel.js"
import { available as wheel_available } from "game/controls/steering_wheel_window.js"
import { hands_start, hands_step } from "game/controls/hands.js"
import { drive_start, drive_step, room_for } from "game/car/drive.js"
import { still_turns, STILL } from "game/car/car.js"
import { inches_of, movement_on } from "game/car/comfort.js"
import { stuck_start, stuck_step, place_back, put_back } from "game/traffic/stuck.js"
import { read_road, street_at, on_lane, beside_lane } from "game/road/road.js"
import { traffic_start, traffic_step, boxes_of } from "game/traffic/traffic.js"
import { guide_start, guide_step, guide_line } from "game/road/guide.js"
import { new_world, open_world, arrive, missing_bytes, go_on_loading, lower_world, fetch_file } from "game/city/world.js"
import { detail_of, detail_named, lower_than, new_pace, keep_pace } from "game/city/detail.js"
import { prepare_drive, use_seat, use_world, draw_drive } from "game/drive/scene.js"
import { view_after } from "game/drive/views.js"
import { say_guide, hush } from "game/drive/guide_voice.js"
import { drive_sounds } from "game/drive/sounds.js"
import { city_of } from "game/drive/panel_map.jsx"
import { StartMap } from "game/drive/map.jsx"
import { Panel } from "game/drive/panel.jsx"
import { on_phone, keep_files } from "game/drive/page.js"
import { numbers } from "game/drive/numbers.js"

const COUNTRY = "Sweden"
const STEP = 1 / 60
// a frame this late (seconds) is not caught up with: the car would jump
const LATE = 0.1
// the car's instruments stand so high over the picture's lower edge's cover, points; from outside, their row stands so high over the
// pedals' feet, over the buttons (panel.css)
const INSTRUMENTS = 68
const ROW = 58
// the gears' card and a little room beside it (panel.css --gears-wide), on a phone and on an iPad; and how high the map's top is over their foot
const GEARS = [66, 80]
const MAP_HIGH = 176
// the map begins so far right of the picture's middle, right of the buttons' row, and is no wider than this; a millimetre of it is so many
// points. The second numbers are an iPad's
const MAP_FROM = [92, 165]
const MAP_WIDEST = 300
const MAP_MILLIMETRE = [0.78, 0.9]
// the way is shown on the car's screen so far ahead, metres
const WAY_SHOWN = 400
// a car is on a street when a lane of it is this near (metres)
const LANE_NEAR = 5
// a tree whose foot is this near a lane's middle hangs over the road, or into the view from behind the car (metres)
const TREE_NEAR = 11
// directions that are turned on again say what is next when it is nearer than this, metres
const SAID_AGAIN = 300
// a car that rolls backwards faster than this (metres a second) makes no sharp turn
const BACKWARDS = 0.5
// a drive that is left holding still, or parked with its engine off, lets the screen sleep after so many seconds
const SLEEPS_AFTER = 180
// how hard what happens to the car knocks in the hands, 0 to 1
const KNOCKS = { kerb: 0.7, tick: 0.25, tock: 0.2, start: 0.5, running: 0.4, stop: 0.5, shift: 0.2, gear: 0.3 }

// what the hands do on the panel and the keyboard (panel.jsx)
const held = { gas: 0, brake: 0, signal: 0, start: 0, gear: "P" }
const keys = drive_keys(held)
const wheel = steering_wheel(held)
// what the real steering wheel and its pedals say in this picture, undefined without one; and what the map says about it
let wheel_felt
const wheel_said = ref("")
const sounds = drive_sounds()

// how finely this device draws the city: by its memory, then by the pictures it keeps up with
let detail = detail_named(new URLSearchParams(location.search).get("detail")) ?? detail_of(on_phone, navigator.deviceMemory)
let pace = new_pace()
const most = { vehicles: numbers.traffic_most, people: numbers.people_most, riders: numbers.riders_most }
const world = new_world(detail)

// the map of the city, once it is read
const city = ref(undefined)
// on the way to a start: { place, share }
const coming = ref(undefined)
const problem = ref("")
const driving = ref(false)
// the drive's first whole picture is drawn: until then the map and its card lie over it
const seen = ref(false)
let road
// the car's inside is read
let seated = false
// the car as the panel reads it
const state = ref(drive_start({ start: { x: 0, z: 0, heading: 0 }, country: COUNTRY }))
// the others on the road (traffic.js), new for each drive
let traffic
let filter = hands_start()
// a car that cannot get away is put back on its street
let stuck = stuck_start()
// the way told (guide.js), what is next on it, and how often it spoke when it was last looked at
let guide
let next_turn
let guide_said = 0
// whether this drive has directions, and whether they are spoken (the panel's button)
const guided = ref(false)
const spoken = ref(true)
// the map of the streets round the car is shown, or only its button
const map_shown = ref(true)
// from where the road is seen (views.js)
const view = ref("driver")
const halted = ref(false)
let starts_seen = 0
// the gear the driver had chosen when it was last looked at
let gear_seen = "P"
let stepped_at = 0
let rest = 0
// what the driver did in the last step (hands.js)
let driver
// when somebody last drove, and whether the screen is kept on
let used_at = 0
let kept_on = true
// the pictures of the road in this second
const pictures = { since: 0, drawn: 0 }

function seconds() {
	return performance.now() / 1000
}

// as many vehicles, riders and people as this detail has
function fewer_on_the_road() {
	numbers.traffic_most = Math.round(most.vehicles * detail.vehicles)
	numbers.people_most = Math.round(most.people * detail.people)
	numbers.riders_most = Math.round(most.riders * detail.vehicles)
}

// once a second: fewer pixels or a lower detail when this device does not keep up
function keep_up(drawn) {
	const said = keep_pace(pace, drawn)
	const lower = lower_than(detail)
	if (said === "lower" && lower !== undefined) {
		// as many pixels as a moment ago
		const pixels = Math.min(1, pace.pixels * detail.pixels / lower.pixels)
		detail = lower
		pace = { ...new_pace(), pixels }
		fewer_on_the_road()
		lower_world(world, detail)
		console.log(`drive: detail ${detail.name} from now on`)
	} else {
		// it keeps up, has other pixels now, or there is nothing lower
	}
}

// ---------------------------------------------------------------------------
// To a start, and back to the map
// ---------------------------------------------------------------------------

async function read_json(file) {
	const response = await fetch(`assets/${file}`)
	if (response.ok) {
		return response.json()
	} else {
		throw new Error(`${file}: ${response.status}`)
	}
}

// the ground, the car and the packs round the start; told(share)
async function read_all(place, told) {
	const { road: road_bytes, seat: seat_bytes, packs } = await read_json("world.json")
	const parts = { road: road === undefined ? 0 : road_bytes, seat: seated ? seat_bytes : 0, city: 0 }
	if (world.packs.length === 0) {
		open_world(world, packs)
	} else {
		// driven through before
	}
	const city_bytes = missing_bytes(world, place)
	const all = (road === undefined ? road_bytes : 0) + (seated ? 0 : seat_bytes) + city_bytes
	const known = parts.road + parts.seat
	function came(part, bytes) {
		parts[part] += bytes
		told(all === 0 ? 1 : (parts.road + parts.seat - known + parts.city * city_bytes) / all)
	}
	async function read_ground() {
		if (road === undefined) {
			road = read_road(await fetch_file("road.bin", (bytes) => came("road", bytes)))
			world.beside_road = (x, z) => beside_lane(road, x, z, TREE_NEAR)
		} else {
			// here since an earlier drive
		}
	}
	async function read_car() {
		if (seated === false) {
			use_seat(await fetch_file("models/seat.bin", (bytes) => came("seat", bytes)))
			seated = true
		} else {
			// sat in before
		}
	}
	await Promise.all([read_ground(), read_car()])
	await arrive(world, place, function told_of(share) {
		parts.city = share
		came("city", 0)
	})
}

// a start on the map was tapped: this is the tap itself, in which alone a page may ask for the phone's motion and the whole screen
async function go(place) {
	if (coming.value === undefined) {
		hand_taken()
		awake(true)
		problem.value = ""
		coming.value = { place, share: 0 }
		prepare_drive()
		try {
			await read_all([place.x, place.y ?? 0, place.z], (share) => { coming.value = { place, share: Math.max(coming.value.share, share) } })
			begin(room_for(road, on_lane(road, place)) ?? place)
		} catch (error) {
			console.log(`drive: ${error.stack ?? error.message}`)
			problem.value = translate("The start could not be loaded. Tap it to try again.")
			awake(false)
			coming.value = undefined
		}
	} else {
		// on the way there already
	}
}

function begin(start) {
	Object.assign(held, { gas: 0, brake: 0, signal: 0, start: 0, gear: "P" })
	state.value = drive_start({ start, country: COUNTRY })
	traffic = traffic_start(road, Math.floor(Math.random() * 100000), COUNTRY)
	filter = hands_start()
	stuck = stuck_start()
	guide = guide_start(city.value, start)
	next_turn = undefined
	guide_said = 0
	guided.value = guide !== undefined
	starts_seen = 0
	gear_seen = "P"
	stepped_at = performance.now()
	rest = 0
	used_at = seconds()
	halted.value = false
	Object.assign(pictures, { since: stepped_at, drawn: 0 })
	seen.value = false
	driving.value = true
	sounds.load()
}

function to_map() {
	driving.value = false
	seen.value = false
	halted.value = false
	sounds.quiet()
	hush()
	awake(false)
}

// the drive holds still
function halt() {
	halted.value = true
	used_at = seconds()
	sounds.quiet()
	hush()
}

// and goes on; a turn that is near is told again
function go_on() {
	halted.value = false
	stepped_at = performance.now()
	choose_spoken(spoken.value)
}

function follow_visibility() {
	if (document.visibilityState === "hidden" && driving.value && halted.value === false) {
		halt()
	} else {
		// seen, or nothing drives
	}
}

// ---------------------------------------------------------------------------
// What the panel's buttons do
// ---------------------------------------------------------------------------

function next_view() {
	view.value = view_after(view.value)
}

function switch_map() {
	map_shown.value = map_shown.value === false
}

// the directions spoken, or only shown
function choose_spoken(value) {
	spoken.value = value
	if (value && next_turn !== undefined && next_turn.metres < SAID_AGAIN) {
		say_guide([next_turn], COUNTRY)
	} else {
		hush()
	}
}

// ---------------------------------------------------------------------------
// The drive
// ---------------------------------------------------------------------------

// what is next on the way, once the car can drive: shown, and said when its time has come
function follow_guide(car) {
	if (guide !== undefined && car.engine === "running") {
		next_turn = guide_step(guide, car, traffic.ways)
		if (next_turn !== undefined && next_turn.again !== guide_said) {
			guide_said = next_turn.again
			if (spoken.value) {
				say_guide(next_turn.sentences, COUNTRY)
			} else {
				// shown only
			}
		} else {
			// said before
		}
	} else {
		// it stands with its engine off
	}
}

function feel(car) {
	for (const event of car.events) {
		if (event === "bump") {
			knock(Math.min(1, 0.4 + car.bump / 12))
			wheel.knocked(Math.min(1, 0.4 + car.bump / 12))
		} else if (KNOCKS[event] !== undefined) {
			knock(KNOCKS[event])
			if (event === "kerb") {
				wheel.knocked(KNOCKS.kerb)
			} else {
				// too small for the wheel
			}
		} else {
			// nothing felt
		}
	}
	wheel.feels(car)
}

// the heading of the street a car stands on at this place, of its lane that goes this way; undefined off the streets
function street_heading(place, heading) {
	const found = street_at(road, place[0], place[2], heading, place[1])
	return found !== undefined && found.away < LANE_NEAR ? found.lane.heading : undefined
}

// R or D chosen while the engine is off starts it, and goes in once it runs: what is tapped always happens. A car whose engine was
// stopped stands in P; while it still rolls its gear stays, or it would brake by itself once the engine runs again
function choose_gear(engine) {
	if (engine === "off" && held.start === starts_seen) {
		if (held.gear !== gear_seen && held.gear !== "P") {
			held.start += 1
		} else if (Math.abs(state.value.speed) < STILL) {
			held.gear = "P"
		} else {
			// it rolls
		}
	} else {
		// it runs, or is about to
	}
	gear_seen = held.gear
}

// a car that is stuck stands on its street again after a moment
function kept_free(car) {
	stuck = stuck_step(stuck, car, driver, STEP, road, boxes_of(traffic), () => place_back(road, traffic, car))
	return stuck.place === undefined ? car : put_back(car, stuck.place)
}

// while the map is shown: what a player with a real steering wheel has to know
function look_for_wheel() {
	if (driving.value === false) {
		wheel.rests()
		wheel_said.value = wheel_words(wheel.product())
	} else {
		// each picture reads it
	}
}

// one step of the game: what the hands say (the phone, or the keyboard where none is held), what the driver does, the car
function step(hand) {
	const typed = keys.step(STEP)
	const tilt = hand.there ? hand : typed
	const { place, heading, speed, wheel, engine, gear } = state.value
	choose_gear(engine)
	const heading_soon = heading + still_turns(speed, wheel, numbers)
	const raw = {
		alone: true, drives: engine === "running" && gear === "D" && speed > -BACKWARDS,
		heading, coming: heading_soon, street: filter.sharp === 0 ? undefined : street_heading(place, heading_soon),
		weight: 1, roll: tilt.roll, pitch: tilt.pitch, yaw: tilt.yaw, roll_rate: tilt.roll_rate, pitch_rate: tilt.pitch_rate, yaw_rate: tilt.yaw_rate, aided: hand.there ? 1 : typed.aided,
		gas: Math.max(held.gas, typed.gas, wheel_felt?.gas ?? 0), brake: Math.max(held.brake, typed.brake, wheel_felt?.brake ?? 0), signal: held.signal, start: held.start > starts_seen, gear: held.gear,
	}
	starts_seen = held.start
	const felt = hands_step(filter, raw, STEP, numbers)
	filter = felt.filter
	driver = wheel_felt === undefined ? felt.driver : steered(felt.driver, wheel_felt, speed, numbers)
	const car = kept_free(drive_step(state.value, driver, STEP, numbers, road, boxes_of(traffic), traffic.ways))
	traffic_step(traffic, car, STEP, numbers)
	state.value = car
	follow_guide(car)
	sounds.heard(car)
	feel(car)
}

// the screen may sleep once the car was left long ago
function keep_screen() {
	const { engine, gear } = state.value
	used_at = halted.value || (engine === "off" && gear === "P") ? used_at : seconds()
	const stays_on = seconds() - used_at < SLEEPS_AFTER
	if (stays_on !== kept_on) {
		kept_on = stays_on
		awake(kept_on)
	} else {
		// as it was
	}
}

function hear_keys() {
	const pressed = keys.pressed()
	const switched = wheel.pressed()
	if (pressed.view || switched.view) {
		next_view()
	} else {
		// seen as it was
	}
	if (pressed.pause) {
		if (halted.value) {
			go_on()
		} else {
			halt()
		}
	} else {
		// as it was
	}
	if (pressed.map || switched.map) {
		to_map()
	} else {
		// it drives on
	}
}

// the game brought up to now, in whole steps
function advance() {
	const now = performance.now()
	const passed = Math.min(LATE, (now - stepped_at) / 1000)
	stepped_at = now
	wheel_felt = wheel.read(passed)
	hear_keys()
	keep_screen()
	if (driving.value && halted.value === false) {
		rest += passed
		const hand = hand_held()
		while (rest >= STEP) {
			rest -= STEP
			step(hand)
		}
	} else {
		// it holds still
	}
	// one piece more of the city near the car: read, or put on the GPU, or let go behind it
	go_on_loading(world, state.value.place)
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

function count_picture() {
	const now = performance.now()
	pictures.drawn += 1
	if (now - pictures.since >= 1000) {
		keep_up(pictures.drawn * 1000 / (now - pictures.since))
		Object.assign(pictures, { since: now, drawn: 0 })
	} else {
		// the second is not over
	}
}

// where the road is on the screen: how much of its height lies under the instruments, and from outside under their row, as the pedals and
// buttons are placed (panel.css: --pedal-bottom); room: where the map stands then, beside the gears, shares of the picture from its left
// and its top, with the picture's height (high) and a millimetre of the map in points
function places_in(box) {
	const edge = safe_area()
	const pedals = Math.max(edge.bottom, 8, 0.2 * box.height - 104)
	const kind = box.height >= 600 ? 1 : 0
	const right = box.width - Math.max(edge.right, 16) - GEARS[kind]
	const left = Math.max(box.width / 2 + MAP_FROM[kind], right - MAP_WIDEST)
	const room = { left: left / box.width, right: right / box.width, top: 1 - (pedals + MAP_HIGH) / box.height, foot: 1 - pedals / box.height, high: box.height, millimetre: MAP_MILLIMETRE[kind] }
	return { below: (INSTRUMENTS + edge.bottom) / box.height, row: (ROW + pedals) / box.height, room }
}

// how much of the car's shaking this picture shows
function movement_in(box) {
	const kind = on_phone === false ? "computer" : box.height >= 600 ? "tablet" : "phone"
	return numbers.movement * movement_on(inches_of(box, kind))
}

function draw_road(canvas, box) {
	advance()
	draw_drive(canvas, box, state.value, { since: rest, ...places_in(box), movement: movement_in(box), traffic, guide: next_turn, way: next_turn === undefined ? [] : guide_line(guide, WAY_SHOWN), view: view.value, map: map_shown.value, road, pixels: pace.pixels })
	if (stuck.dark > 0) {
		canvas.rect(box.x, box.y, box.width, box.height, { fill: `rgba(0, 0, 0, ${stuck.dark})` })
	} else {
		// it drives
	}
	count_picture()
	if (seen.value === false && all_made()) {
		seen.value = true
		coming.value = undefined
	} else {
		// seen already, or something of it is still left out
	}
}

// the road over the whole window, drawn at each of the screen's frames
function Road() {
	const size = ref({ width: 1, height: 1 })
	function drawn(canvas) {
		const box = { x: 0, y: 0, ...size.value }
		untrack(() => draw_road(canvas, box))
		canvas.again()
	}
	const canvas = <canvas class="picture" name="road" width={() => size.value.width} height={() => size.value.height} draw={drawn} />
	canvas.on_resize(function resized({ width, height }) {
		if (width !== size.value.width || height !== size.value.height) {
			size.value = { width: Math.max(1, width), height: Math.max(1, height) }
		} else {
			// the same size
		}
	})
	return canvas
}

const steers = computed(() => refused.value ? translate("Without its motion the phone cannot steer. Close this page, open it again and tap Allow.") : "")

function App() {
	return (
		<div class="screen">
			<Show when={driving}>
				{() => <Road />}
			</Show>
			<Show when={seen}>
				{() => <div class="page"><Panel held={held} state={state} to_map={to_map} map_shown={map_shown} switch_map={switch_map} guided={guided} spoken={spoken} choose_spoken={choose_spoken} view={view} next_view={next_view} halted={halted} go_on={go_on} problem={steers} /></div>}
			</Show>
			<Show when={computed(() => seen.value === false && city.value !== undefined)}>
				{() => <div class="page"><StartMap city={city.value} go={go} coming={coming} problem={problem} wheel_said={wheel_said} /></div>}
			</Show>
		</div>
	)
}

fewer_on_the_road()
Object.assign(world, { leaves_from: numbers.leaves_from, fine_reach: numbers.fine_reach, fine_ahead: numbers.fine_ahead })
use_world(world)
document.addEventListener("visibilitychange", follow_visibility)
if (wheel_available) {
	setInterval(look_for_wheel, 500)
} else {
	// a browser: no wheel
}
mount(App)
keep_files()
city.value = city_of(await read_json("map.json"))
