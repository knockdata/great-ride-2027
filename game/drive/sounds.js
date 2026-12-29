// game/drive/sounds.js — what driving sounds like: the engine by its turns and its load, tyres, setts, wind, squeal, and a short sound for
// each thing that happens. The sounds are assets/sounds/*.wav.
//
//   const sounds = drive_sounds()
//   sounds.load()            the files fetched, once: what is not there yet is not heard yet
//   sounds.heard(state)      after each step (drive.js): the engine at its turns and its load, tyres, wind, and its events
//   sounds.quiet()           everything stops, faded in 45 ms
//
// Of the state (drive.js): time, speed, gas, turns, engine, slip (the squeal), bump (metres a second), events.
import { load_sound, play, stop, adjust, time } from "lib/media/audio.js"

const TURNS = [800, 1200, 1700, 2400, 3300, 4500, 6000]
const LOADS = ["light", "heavy"]
const NOISES = ["asphalt", "setts", "wind", "squeal"]
const SHOTS = ["starter", "stop", "tick", "tock", "kerb", "bump_1", "bump_2", "bump_3"]
// every engine loop is this long and holds turns / 100 cycles (make_sounds.py)
const ENGINE_SECONDS = 1.2
// the range a sound's speed can be changed in (lib/media/audio.h)
const LEAST_RATE = 0.25
const MOST_RATE = 4
const ENGINE_VOLUME = 0.75
const FADE_SECONDS = 0.05
const SILENT = 0.001
const NAMES = [...TURNS.flatMap((turns) => LOADS.map((word) => `engine_${turns}_${word}`)), ...NOISES, ...SHOTS]
// how far ahead loops are started, so those given the same moment start on the same sample
const START_AHEAD = 0.04

// a number held between two others
function held_between(value, least, most) {
	return Math.max(least, Math.min(most, value))
}

// how much of the engine loop recorded at TURNS[index] sounds at these turns: it and its neighbour crossfade at equal power
function turns_share(index, turns) {
	const at = held_between(turns, TURNS[0], TURNS[TURNS.length - 1])
	let share = 0
	if (index > 0 && at >= TURNS[index - 1] && at <= TURNS[index]) {
		share = Math.sin(Math.PI / 2 * Math.log(at / TURNS[index - 1]) / Math.log(TURNS[index] / TURNS[index - 1]))
	} else if (index < TURNS.length - 1 && at >= TURNS[index] && at <= TURNS[index + 1]) {
		share = Math.cos(Math.PI / 2 * Math.log(at / TURNS[index]) / Math.log(TURNS[index + 1] / TURNS[index]))
	} else {
		// further off than a neighbour
	}
	return share
}

// the name of the knock for how fast the car went into the thing, metres a second
function bump_name(speed) {
	let name = "bump_1"
	if (speed > 6) {
		name = "bump_3"
	} else if (speed > 2.5) {
		name = "bump_2"
	} else {
		// a touch
	}
	return name
}

// the rules: what each loop's volume and speed are and which short sounds begin, a step at a time
function drive_mix() {
	const volumes = new Map()
	let before
	let running = 0
	let turns = 800
	let load = 0
	let bumped = -9

	// a loop's volume brought a part of the way to what is wanted, so nothing jumps
	function eased(name, wanted, delta) {
		const old = volumes.get(name) ?? 0
		let next = old + (wanted - old) * Math.min(1, delta / FADE_SECONDS)
		if (wanted === 0 && next < SILENT) {
			next = 0
		} else {
			// still to be heard
		}
		volumes.set(name, next)
		return next
	}

	// one step: the loops' volumes and speeds and the short sounds that begin now
	function step(state) {
		const delta = before === undefined ? 1 / 60 : held_between(state.time - before.time, 0, 0.1)
		const speed = Math.abs(state.speed)
		const going = state.engine === "running"
		running += ((going ? 1 : 0) - running) * Math.min(1, delta / (going ? 0.16 : 0.05))
		if (going === false && running < 0.01) {
			running = 0
		} else {
			// heard, or coming
		}
		if (state.turns > 500) {
			turns += (state.turns - turns) * Math.min(1, delta / 0.04)
		} else {
			// an engine dying keeps its last turns while it fades
		}
		load += (state.gas - load) * Math.min(1, delta / 0.1)
		const loops = {}
		for (let index = 0; index < TURNS.length; index++) {
			for (const word of LOADS) {
				const name = `engine_${TURNS[index]}_${word}`
				const part = word === "light" ? Math.cos(Math.PI / 2 * load) : Math.sin(Math.PI / 2 * load)
				const volume = eased(name, running > 0 ? ENGINE_VOLUME * running * part * turns_share(index, turns) : 0, delta)
				const rate = turns / TURNS[index]
				const reachable = rate >= LEAST_RATE && rate <= MOST_RATE
				// all of the engine's loops run while it does, silent or not, so they stay in step with each other
				loops[name] = { volume, rate: held_between(rate, LEAST_RATE, MOST_RATE), awake: volume > 0 || (running > 0 && reachable) }
			}
		}
		const on_setts = state.surface === "setts"
		const rolling = Math.min(1, speed / 25)
		const wanted = {
			asphalt: on_setts ? 0 : 0.55 * Math.pow(rolling, 1.2),
			setts: on_setts ? 0.42 * Math.pow(Math.min(1, speed / 12), 0.8) : 0,
			// from 60 km an hour
			wind: 0.7 * held_between((speed - 16.7) / 20, 0, 1),
			squeal: 0.45 * held_between(state.slip, 0, 1),
		}
		const rates = {
			asphalt: 0.75 + speed / 50,
			setts: held_between(speed / 8, 0.35, 1.8),
			wind: 0.85 + speed / 120,
			squeal: 0.94 + Math.min(1, speed / 30) * 0.12,
		}
		for (const name of NOISES) {
			const volume = eased(name, wanted[name], delta)
			loops[name] = { volume, rate: rates[name], awake: volume > 0 }
		}
		const shots = []
		for (const event of state.events) {
			if (event === "start") {
				shots.push({ name: "starter", volume: 0.8, rate: 1 })
			} else if (event === "stop" || event === "stall") {
				shots.push({ name: "stop", volume: 0.8, rate: 1 })
			} else if (event === "tick" || event === "tock") {
				shots.push({ name: event, volume: 0.55, rate: 1 })
			} else if (event === "kerb" && state.time - bumped > 0.15) {
				bumped = state.time
				shots.push({ name: "kerb", volume: held_between(0.35 + speed / 20, 0, 0.9), rate: 1 })
			} else if (event === "bump" && state.time - bumped > 0.15) {
				bumped = state.time
				shots.push({ name: bump_name(Math.abs(state.bump)), volume: 0.85, rate: 1 })
			} else {
				// no sound of its own (running, shift), or a knock a moment after the last
			}
		}
		before = { time: state.time }
		return { loops, shots }
	}

	return { step }
}

// the mix played
export function drive_sounds() {
	const loaded = new Map()
	const playing = new Map()
	let shots = []
	let mix = drive_mix()
	// how many engine cycles (two turns each) have gone by, and when that was counted, so a loop started later falls in step
	let cycles = 0
	let cycles_at = 0
	let cycles_a_second = 0

	let loading = false

	async function load_one(name) {
		try {
			const response = await fetch(`assets/sounds/${name}.wav`)
			loaded.set(name, load_sound(new Uint8Array(await response.arrayBuffer())))
		} catch (error) {
			console.log(`drive: no sound ${name}: ${error.message}`)
		}
	}

	function load() {
		if (loading === false) {
			loading = true
			NAMES.forEach(load_one)
		} else {
			// fetched for an earlier drive
		}
	}

	// a loop started, an engine's at the place in its cycle where the others are
	function start_loop(name, wanted, at) {
		const options = { volume: wanted.volume, playback_rate: wanted.rate, loop: true, at }
		if (name.startsWith("engine_")) {
			const loop_cycles = Number(name.split("_")[1]) / 100
			const gone = (cycles + cycles_a_second * START_AHEAD) / loop_cycles
			options.offset = (gone - Math.floor(gone)) * ENGINE_SECONDS
		} else {
			// a noise may start anywhere
		}
		playing.set(name, { id: play(loaded.get(name), options), volume: wanted.volume, rate: wanted.rate })
	}

	// after each step
	function heard(state) {
		if (loaded.size > 0) {
			const next = mix.step(state)
			const now = time()
			cycles += cycles_a_second * Math.max(0, now - cycles_at)
			cycles_at = now
			cycles_a_second = state.turns / 120
			const at = now + START_AHEAD
			for (const [name, wanted] of Object.entries(next.loops)) {
				const loop = playing.get(name)
				if (wanted.awake && loop === undefined && loaded.has(name)) {
					start_loop(name, wanted, at)
				} else if (wanted.awake && loop !== undefined) {
					if (Math.abs(wanted.volume - loop.volume) > 0.002 || Math.abs(wanted.rate - loop.rate) > 0.002 || (wanted.volume === 0 && loop.volume > 0)) {
						loop.volume = wanted.volume
						loop.rate = wanted.rate
						adjust(loop.id, { volume: wanted.volume, playback_rate: wanted.rate })
					} else {
						// as it was
					}
				} else if (wanted.awake === false && loop !== undefined) {
					stop(loop.id)
					playing.delete(name)
				} else {
					// silent and not playing
				}
			}
			for (const shot of next.shots) {
				if (loaded.has(shot.name)) {
					shots.push({ id: play(loaded.get(shot.name), { volume: shot.volume, playback_rate: shot.rate }), volume: shot.volume, until: now + 2 })
				} else {
					// not here yet
				}
			}
			shots = shots.filter((shot) => shot.until > now)
		} else {
			// none is here yet
		}
	}

	// everything faded out and stopped; what is heard after this starts afresh
	function quiet() {
		const ending = [...playing.values(), ...shots]
		playing.clear()
		shots = []
		mix = drive_mix()
		for (let part = 1; part <= 3; part++) {
			setTimeout(() => {
				for (const one of ending) {
					if (part < 3) {
						adjust(one.id, { volume: one.volume * (1 - part / 3) })
					} else {
						stop(one.id)
					}
				}
			}, part * 15)
		}
	}

	return { load, heard, quiet }
}
