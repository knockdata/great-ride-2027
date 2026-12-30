// game/city/world.js — a city in several packs, read and let go while one drives.
//
//   new_world(detail)                  a world without any city, drawn and loaded as finely as detail says (detail.js)
//   open_world(world, list)            from now on its packs are these: world.json, read
//   await arrive(world, place, told)   the packs right round a place [x, y, z] read and put on the GPU, before one starts there; told is
//                                      called with how many of their bytes came, 0 to 1
//   missing_bytes(world, place)        how many bytes arrive() would fetch there
//   go_on_loading(world, place)        once a frame: a pack is read once the place is within its detail's load metres of a square it
//                                      draws and let go past let_go; fetched and unpacked beside the page (unpack_worker.js), put on the
//                                      GPU a small step a frame
//   lower_world(world, detail)         drawn and loaded as this lower detail says from now on, the packs that are there read again one
//                                      after the other, each drawn as it was until its coarser form is there
//   await fetch_file(file, told)       a file of the assets: its bytes; told(bytes, all) as they come
//
// world.json: [{ name, file, models (the files its models are in), bytes (all of them; the shared ones count for the first pack), low, high,
// squares: [[column, row], ...], later }]. squares: those of 64 metres (column floor(x / 64), row floor(z / 64)) that it draws whole: houses,
// ground, water; in these no other pack draws anything; a pack without any (a building of its own) lies in its box, low to high. "far" (a simple version of every house along the drive, and what drives) and
// "horizon" (those behind them) say everywhere: they are never let go. later: read once one drives, not before.
// A pack that cannot be read is asked for again after AGAIN seconds: on a phone the network goes and comes.
//
// The plants' picture is a file of its own, read once before the first pack that names it, and one picture on the GPU for all of them.
import { pause, wait, let_go_of_bytes } from "lib/process.js"
import { city_of, make_world, set_detail, join_world, leave_world, ready_city, prepare_world, give_up_city, has_plants, add_plants, plants_taken } from "game/city/city.js"
import Unpacker from "game/city/unpack_worker.js?worker"

const SQUARE = 64
// how far each pack is, is measured again once the place moved so many metres
const MEASURE_METRES = 8
// a drive begins once the packs so near are there, metres; the next ones come while one drives
const ARRIVE = 130
const AGAIN = 5
// the share of a pack's wait that is fetching it
const FETCHED = 0.85

// ---------------------------------------------------------------------------
// The worker
// ---------------------------------------------------------------------------

let unpacker
let next_number = 1
const asked = new Map()

function heard({ data }) {
	const { told, resolve, reject } = asked.get(data.number)
	if (data.bytes !== undefined) {
		told(data.bytes, data.all)
	} else {
		asked.delete(data.number)
		if (data.problem === undefined) {
			resolve(data.answer)
		} else {
			reject(new Error(data.problem))
		}
	}
}

function ask(question, told) {
	if (unpacker === undefined) {
		unpacker = new Unpacker()
		unpacker.onmessage = heard
	} else {
		// it runs
	}
	const number = next_number
	next_number += 1
	return new Promise((resolve, reject) => {
		asked.set(number, { told, resolve, reject })
		unpacker.postMessage({ ...question, number, folder: new URL("assets/", document.baseURI).href })
	})
}

export function fetch_file(file, told) {
	return ask({ kind: "bytes", file }, told)
}

// ---------------------------------------------------------------------------
// The packs
// ---------------------------------------------------------------------------

export function new_world(detail) {
	return { ...make_world([], detail), packs: [], measured: undefined, driving: false }
}

export function open_world(world, list) {
	world.packs = list.map((pack) => ({ ...pack, state: "away", city: undefined, drawn: undefined, kept: undefined, came: 0, finer: undefined, away: 0, broken_at: -Infinity, too_fine: false }))
}

// a pack's city taken out and its memory given back
function let_go(world, pack) {
	if (pack.state === "here") {
		leave_world(world, pack.city)
	} else {
		// on its way to the GPU, in no world yet
		give_up_city(pack.city)
		let_go_of_bytes(pack.drawn)
	}
	let_go_of_bytes(pack.kept)
	Object.assign(pack, { city: undefined, drawn: undefined, kept: undefined, state: "away" })
}

// what an earlier, finer reading of a pack left drawn given back, once the coarser one is there or the place is far away (lower_world)
function let_go_finer(world, pack) {
	if (pack.finer !== undefined) {
		leave_world(world, pack.finer.city)
		let_go_of_bytes(pack.finer.kept)
		pack.finer = undefined
	} else {
		// read once
	}
}

function away_from_box(place, west, north, east, south) {
	return Math.hypot(Math.max(west - place[0], 0, place[0] - east), Math.max(north - place[2], 0, place[2] - south))
}

// metres from a place to the nearest square a pack draws, 0 on one; to its box where it draws none whole
function away_from(pack, place) {
	const [boxes, inside] = [pack.squares.map(([column, row]) => [column * SQUARE, row * SQUARE, (column + 1) * SQUARE, (row + 1) * SQUARE]), [...pack.low, ...pack.high]]
	return pack.everywhere ? 0 : Math.min(...(boxes.length > 0 ? boxes : [inside]).map((box) => away_from_box(place, ...box)))
}

function measure(world, place) {
	world.place = place
	if (world.measured === undefined || Math.hypot(place[0] - world.measured[0], place[2] - world.measured[2]) > MEASURE_METRES) {
		for (const pack of world.packs) {
			pack.away = away_from(pack, place)
		}
		world.measured = [...place]
	} else {
		// as far as before
	}
}

async function fetch_plants(world, { leaves_name, leaves_side }, told) {
	if (leaves_name !== undefined && has_plants(world, leaves_name) === false) {
		add_plants(world, leaves_name, await ask({ kind: "plants", file: `plants/${leaves_name}.bin`, side: leaves_side }, told))
	} else {
		// here since an earlier pack
	}
}

async function read_pack(world, pack) {
	pack.state = "reading"
	pack.came = 0
	function told(bytes) {
		pack.came += bytes
		world.told?.()
	}
	const { rich, close } = world.detail
	try {
		const own = await ask({ kind: "pack", file: pack.file, models: pack.models, detail: { rich, close } }, told)
		await fetch_plants(world, own.record, told)
		if (pack.too_fine === false) {
			Object.assign(pack, { city: city_of(own), drawn: own.drawn, kept: own.kept, state: "readying" })
		} else {
			// a lower detail came meanwhile, which wants less of it on the GPU
			let_go_of_bytes(own.drawn)
			let_go_of_bytes(own.kept)
			Object.assign(pack, { state: "away", too_fine: false })
		}
	} catch (error) {
		pack.state = "away"
		pack.broken_at = performance.now()
		console.log(`city: ${pack.file} is not read: ${error.message}`)
	}
}

export function lower_world(world, detail) {
	set_detail(world, detail)
	for (const pack of world.packs.filter((one) => one.everywhere !== true)) {
		if (pack.state === "readying") {
			// not seen yet: given back at once; a finer one that is drawn stays
			let_go(world, pack)
		} else if (pack.state === "here" && pack.away < detail.load) {
			// drawn as it is until the coarser one is read, or the far city's plain houses and trees would stand here for a moment
			pack.finer = { city: pack.city, kept: pack.kept }
			Object.assign(pack, { city: undefined, kept: undefined, state: "away" })
		} else if (pack.state === "here") {
			let_go(world, pack)
		} else {
			pack.too_fine = pack.state === "reading"
		}
	}
}

function is_wanted(world, pack, metres) {
	return pack.away < metres && (world.driving || pack.later !== true)
}

// one step more of what lies within so many metres
function step(world, metres) {
	const readying = world.packs.find((pack) => pack.state === "readying")
	const reading = world.packs.some((pack) => pack.state === "reading")
	const now = performance.now()
	const wanted = world.packs.filter((pack) => pack.state === "away" && is_wanted(world, pack, metres) && now - pack.broken_at > AGAIN * 1000).sort((one, other) => (one.later === true) - (other.later === true) || one.away - other.away)[0]
	const past = world.packs.find((pack) => (pack.state === "here" || pack.finer !== undefined) && pack.away > world.detail.let_go)
	if (past !== undefined) {
		if (past.state === "here" || past.state === "readying") {
			let_go(world, past)
		} else {
			// being read again, or waiting for it
		}
		let_go_finer(world, past)
	} else if (readying !== undefined) {
		if (ready_city(world, readying.city) === false) {
			readying.state = "here"
			join_world(world, readying.city)
			let_go_finer(world, readying)
			// the GPU has its own copy: tens of megabytes given back now
			let_go_of_bytes(readying.drawn)
			readying.drawn = undefined
			for (const pixels of plants_taken(world)) {
				let_go_of_bytes(pixels)
			}
		} else {
			// the rest in the next frames
		}
	} else if (wanted !== undefined && reading === false) {
		// one at a time: each takes some tens of megabytes while it is unpacked
		world.reading = read_pack(world, wanted)
	} else {
		// being read, or all is here
	}
}

export function go_on_loading(world, place) {
	world.driving = true
	measure(world, place)
	step(world, world.detail.load)
}

// the packs right round a place that are not there yet
function missing_near(world, place) {
	world.driving = false
	measure(world, place)
	return world.packs.filter((pack) => pack.state !== "here" && is_wanted(world, pack, ARRIVE))
}

export function missing_bytes(world, place) {
	return missing_near(world, place).reduce((sum, pack) => sum + pack.bytes, 0)
}

// how much of a pack is there, 0 to 1: fetching it is most of the wait, then it is unpacked and put on the GPU
function share_of(pack) {
	const came = Math.min(1, pack.came / pack.bytes)
	return pack.state === "here" ? 1 : pack.state === "readying" ? FETCHED : pack.state === "reading" ? came * FETCHED : 0
}

export async function arrive(world, place, told) {
	const wanted = missing_near(world, place)
	const all = wanted.reduce((sum, pack) => sum + pack.bytes, 0)
	const begun = performance.now()
	function tell() {
		told(all === 0 ? 1 : wanted.reduce((sum, pack) => sum + pack.bytes * share_of(pack), 0) / all)
	}
	prepare_world(world)
	world.told = tell
	while (wanted.some((pack) => pack.state !== "here")) {
		step(world, ARRIVE)
		if (world.packs.some((pack) => pack.state === "reading")) {
			await world.reading
		} else if (world.packs.some((pack) => pack.state === "readying")) {
			await pause()
		} else {
			// one broke off a moment ago, for an earlier start: asked for again soon
			await wait(200)
		}
		tell()
		if (wanted.some((pack) => pack.broken_at > begun)) {
			throw new Error("the packs round the start could not be fetched")
		} else {
			// they come
		}
	}
	world.told = undefined
}
