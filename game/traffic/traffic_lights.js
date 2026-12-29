// game/traffic/traffic_lights.js — the traffic lights (1223-6): which lamp is lit when, and the lamps of every post as the city
// draws them.
//
//   light_of(controller, phase, time)      RED, READY (red and yellow: it is about to go), GREEN or YELLOW
//   green_of(controller, phase, time)      { since, left }: how many seconds it has been green and stays so; undefined when it is not
//   lamps_of(ways, time, x, z, reach)      the lamps of the posts within reach metres of a place (game/city/city.js seen.lamps)
//
// A controller is one crossing's, or that of crossings close together: [x, z, seconds of a round, seconds of phase 0's green, seconds
// it is shifted by]. Phase 0 is its main street, phase 1 what crosses it, walkers too: green the one, then yellow, all red, green
// the other. The city's own models of the posts have their red lamp lit (Bird's city stands still): here each lamp gets a lens over
// it, a dark one or a lit one.
export const RED = 0
export const READY = 1
export const GREEN = 2
export const YELLOW = 3
const YELLOW_SECONDS = 3
const ALL_RED = 1
const READY_SECONDS = 1.2
const RED_LAMP = [1, 0.09, 0.03]
const YELLOW_LAMP = [1, 0.52, 0.04]
const GREEN_LAMP = [0.06, 1, 0.42]
const DARK_RED = [0.075, 0.012, 0.01]
const DARK_YELLOW = [0.075, 0.045, 0.01]
const DARK_GREEN = [0.008, 0.05, 0.022]
// brighter, the screen would pale them
const LIT = 1.3
// a lens stands this far before the model's own
const BEFORE = 0.014
// the posts' heads (city/roadside_lights.py), each lamp { metres across, up, along, its radius, which lamp (0 red, 1 yellow, 2 green),
// for walkers, looks aside, looks back }. A car light's post has a head on its back too, the secondary signal: who waits at the stop
// line has the head of their own post beside and over them, outside the windscreen, and reads the one beyond the crossing
const HEADS = [
	[...car_head(0, 2.5, 0.08), ...back_head(0, 2.5, 0.292), ...walker_side(-0.182)],
	[...car_head(-4, 5.1, 0.02), ...back_head(-4, 5.1, 0.252), ...car_head(0, 2.5, 0.12), ...back_head(0, 2.5, 0.332)],
	[0, 1, 2].map((lamp) => ({ across: 0, up: 1.78 + (2 - lamp) * 0.14, along: 0.095 + BEFORE, radius: 0.052, lamp, walker: false, aside: false, back: false })),
	[{ across: 0, up: 2.475, along: 0.152 + BEFORE, radius: 0.085, lamp: 0, walker: true, aside: false, back: false }, { across: 0, up: 2.245, along: 0.152 + BEFORE, radius: 0.085, lamp: 2, walker: true, aside: false, back: false }],
]

// a head with three lenses, green at its foot
function car_head(across, foot, along) {
	return [0, 1, 2].map((lamp) => ({ across, up: foot + 0.15 + (2 - lamp) * 0.26, along: along + 0.112 + BEFORE, radius: 0.1, lamp, walker: false, aside: false, back: false }))
}

// the same head on the post's back, its lenses so many metres behind the post's foot: it looks the other way
function back_head(across, foot, behind) {
	return [0, 1, 2].map((lamp) => ({ across, up: foot + 0.15 + (2 - lamp) * 0.26, along: -behind - BEFORE, radius: 0.1, lamp, walker: false, aside: false, back: true }))
}

// the small head for walkers at a car light's side: it looks across the road
function walker_side(across) {
	return [{ across: across - BEFORE, up: 2.335, along: 0, radius: 0.075, lamp: 0, walker: true, aside: true, back: false }, { across: across - BEFORE, up: 2.135, along: 0, radius: 0.075, lamp: 2, walker: true, aside: true, back: false }]
}

// where a controller's clock stands in its round, and from when to when a phase is green in it
function round_of(controller, phase, time) {
	const [, , seconds, green, shift] = controller
	return { now: (((time + shift) % seconds) + seconds) % seconds, from: phase === 0 ? 0 : green + YELLOW_SECONDS + ALL_RED, to: phase === 0 ? green : seconds - YELLOW_SECONDS - ALL_RED }
}

export function green_of(controller, phase, time) {
	const { now, from, to } = round_of(controller, phase, time)
	return now >= from && now < to ? { since: now - from, left: to - now } : undefined
}

export function light_of(controller, phase, time) {
	const seconds = controller[2]
	const { now, from, to } = round_of(controller, phase, time)
	const before = phase === 0 ? seconds - READY_SECONDS : from - READY_SECONDS
	let light = RED
	if (now >= from && now < to) {
		light = GREEN
	} else if (now >= to && now < to + YELLOW_SECONDS) {
		light = YELLOW
	} else if (now >= before && now < before + READY_SECONDS) {
		light = READY
	} else {
		// the others drive
	}
	return light
}

// whether a lamp (0 red, 1 yellow, 2 green) is lit under a light
function is_lit(lamp, light) {
	return lamp === 0 ? light === RED || light === READY : lamp === 1 ? light === READY || light === YELLOW : light === GREEN
}

// walkers go while the street they cross is held, and not in the last seconds before it goes
function walkers_light(controller, phase, time) {
	return light_of(controller, phase, time) === RED && light_of(controller, phase, time - 2) === RED && light_of(controller, phase, time + 5) === RED ? GREEN : RED
}

export function lamps_of(ways, time, x, z, reach) {
	const lamps = []
	for (const [kind, post_x, post_y, post_z, turn, number, phase] of ways.posts) {
		if (Math.abs(post_x - x) < reach && Math.abs(post_z - z) < reach) {
			const controller = number < 0 ? undefined : ways.controllers[number]
			// a post whose crossing is none of the network's shows the traffic there its green
			const light = controller === undefined ? GREEN : light_of(controller, phase, time)
			const walkers = controller === undefined ? RED : walkers_light(controller, phase, time)
			const along_x = Math.cos(turn)
			const along_z = -Math.sin(turn)
			const out_x = Math.sin(turn)
			const out_z = Math.cos(turn)
			for (const head of HEADS[kind]) {
				const lit = is_lit(head.lamp, head.walker ? walkers : light)
				const colour = lit ? (head.lamp === 0 ? RED_LAMP : head.lamp === 1 ? YELLOW_LAMP : GREEN_LAMP) : head.lamp === 0 ? DARK_RED : head.lamp === 1 ? DARK_YELLOW : DARK_GREEN
				lamps.push({
					place: [post_x + along_x * head.across + out_x * head.along, post_y + head.up, post_z + along_z * head.across + out_z * head.along],
					way: head.aside ? [-along_x, 0, -along_z] : head.back ? [-out_x, 0, -out_z] : [out_x, 0, out_z],
					radius: head.radius, colour, strength: lit ? LIT : 0,
				})
			}
		} else {
			// too far away to be told
		}
	}
	return lamps
}
