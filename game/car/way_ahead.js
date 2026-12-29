// game/car/way_ahead.js — the way the car is about to take (1223-6), on the lanes and the ways through the crossings that the others
// drive on (traffic_ways.js). Who comes to a bend too fast is slowed down before it, and who steers into it is led along his lane: on
// 24 December an iPad tilted by ten degrees at 45 km/h was to take a corner that needs a third of the wheel at 30.
//
//   way_start()                                          nothing known yet
//   way_step(way, ways, state, driver, delta, numbers)   the same a step later. ways: ways_of(road), undefined where there are none;
//                                                        state: drive.js; driver: hands.js
//   slowed(driver, way, numbers)                         driver as it was, or with less gas and the brake as hard as the bends take
// way: { on (the path the car drives on, its number; undefined off the lanes), along (metres of it), aside (metres to its middle), route
// (the paths it takes after that), hands (the wheel as the choice of the way takes it, a moment late, -1 to 1), slows (how hard it has to
// brake for the bends, metres a second squared, 0: not at all), eases (how much of the gas is taken away, 0 to 1), leads (how firmly it
// is led, 0 to 1), helped (how much its way is bent for that beside what the player steers, 1 / metres, + to the right), waited (seconds
// since the lanes were last looked for) }
import { point_on, THROUGH, TRACK } from "game/road/traffic_ways.js"
import { front_most, WHEELBASE } from "game/car/car.js"
import { pedal_for } from "game/car/brake_help.js"
import { STOREY } from "game/road/road.js"

const DEGREES = 180 / Math.PI
// a square of so many metres holds the numbers of the paths that run through it
const SQUARE = 48
// the car drives on a path when that is no farther from its middle than this, metres, and runs its way within so many degrees; once on it,
// it is off it only from the second on
const BESIDE = 4.5
const LEAVES = 6
const SAME_WAY = 50
// a way through a crossing is as good as a lane that lies so much nearer, metres; so is a path that runs a degree less askew
const LANES_FIRST = 1
const ASKEW = 0.05
// the lanes are looked for again so often, seconds, off them, and where the car is so far to the side of its path, metres, or so many
// degrees askew to it; another is then taken when it lies so much better, metres
const LOOKS_EVERY = 0.25
const LOOKS_ASIDE = 1.2
const LOOKS_ASKEW = 20
const BETTER = 0.8
// metres back and on from where the car was on its path that it can be a step later
const BACK = 3
const ON = 6
// which way the hands mean is told by the wheel each of them takes to get to a place so far on: metres, and seconds of driving. Hands
// steer less than it takes when they are fast: their wheel counts so many times. It is believed after so many seconds
const MEANS = 6
const MEANS_SECONDS = 0.8
const MEANT = 2.2
const BELIEVED = 0.12
// the way chosen before stays unless another needs so much less, a share of the wheel; in the crossing another can still be meant while
// it is no farther from the car than this, metres
const KEEPS = 0.12
const STILL_MEANT = 3
// a signal says it from so many metres before the crossing on; without a turn of so many degrees to that side it says nothing
const SIGNALLED = 60
const TURNS = 25
// the bends are measured every so many metres, over so many of these pieces, as far ahead as this; on the way as a car drives it, each
// place the middle of those so many pieces before and after it: a lane that jumps a little aside is no bend, a corner is one
const PIECE = 2
const PIECES = 5
const EVENED = 2
const FARTHEST = 80
// what a bend may pull to the side, metres a second squared: gentle, and for who presses the gas far down
const PULLS = 3.5
const PULLS_PRESSED = 6
// from so much braking on the gas is let go little by little, from so much on the car brakes, and until so much; never harder than this
const EASES_FROM = 0.8
const EASED = 1.8
const BRAKES_FROM = 2.4
const BRAKES_UNTIL = 0.6
const BRAKES_MOST = 7
// the lane is looked at so far ahead to steer along it: metres, and seconds of driving
const LOOK = 4
const LOOK_SECONDS = 0.45
// a bend is one from the first on, 1 / metres, and wholly from the second: the slighter ones are lane_help.js's
const BEND = 1 / 130
const BEND_WHOLE = 1 / 70
// who steers into it at all is led; who steers this much more than it takes means to go elsewhere
const STEERS = 0.01
const STEERS_WHOLE = 0.05
const MORE = 0.25
const MUCH_MORE = 0.6
// after a bend the help goes away within so many seconds, while the hands come back to the middle
const FADES = 0.9

const place = { x: 0, z: 0, y: undefined }

export function way_start() {
	return { on: undefined, along: 0, aside: 0, route: [], hands: 0, slows: 0, eases: 0, leads: 0, helped: 0, waited: LOOKS_EVERY }
}

// 0 up to low, 1 from high on
function rising(value, low, high) {
	return Math.max(0, Math.min(1, (value - low) / (high - low)))
}

function between(least, value, most) {
	return Math.max(least, Math.min(most, value))
}

// the shorter way round from one heading to another, degrees
function turned_from(from, to) {
	return ((to - from) % 360 + 540) % 360 - 180
}

function square_of(x, z) {
	return Math.floor(x / SQUARE) * 65536 + Math.floor(z / SQUARE)
}

// the paths by square, made once for a road
function squares_of(ways) {
	if (ways.squares === undefined) {
		ways.squares = new Map()
		for (const path of ways.paths.filter((one) => one.kind !== TRACK)) {
			for (let x = Math.floor((path.low[0] - BESIDE) / SQUARE); x <= Math.floor((path.high[0] + BESIDE) / SQUARE); x += 1) {
				for (let z = Math.floor((path.low[1] - BESIDE) / SQUARE); z <= Math.floor((path.high[1] + BESIDE) / SQUARE); z += 1) {
					const square = square_of(x * SQUARE, z * SQUARE)
					if (ways.squares.has(square)) {
						ways.squares.get(square).push(path.number)
					} else {
						ways.squares.set(square, [path.number])
					}
				}
			}
		}
	} else {
		// made before
	}
	return ways.squares
}

// the heading of a path at one of its places, degrees
function heading_at(path, index) {
	const one = Math.max(0, index - 1)
	const two = Math.min(path.x.length - 1, index + 1)
	return Math.atan2(path.x[two] - path.x[one], path.z[one] - path.z[two]) * DEGREES
}

// the place of a path nearest to the car between two of its metres: { away, along, askew (degrees from the car's heading) }
function nearest(path, state, from, to) {
	const [x, y, z] = state.place
	const last = path.x.length - 1
	let best = Math.max(0, Math.min(last, Math.floor(from / path.step)))
	let away = Infinity
	for (let index = best; index <= Math.min(last, Math.ceil(to / path.step)); index += 1) {
		const far = Math.hypot(path.x[index] - x, path.z[index] - z)
		if (far < away && !(Math.abs((path.y?.[index] ?? y) - y) > STOREY)) {
			away = far
			best = index
		} else {
			// farther off, or on another storey
		}
	}
	return { away, along: best * path.step, askew: turned_from(state.heading, heading_at(path, best)) }
}

// the path the car drives on, looked for among all that lie there: { on, along, away }, or undefined
function looked_for(ways, state) {
	let found = undefined
	let least = Infinity
	for (const number of squares_of(ways).get(square_of(state.place[0], state.place[2])) ?? []) {
		const path = ways.paths[number]
		const near = nearest(path, state, 0, path.long)
		const worse = near.away + Math.abs(near.askew) * ASKEW + (path.kind === THROUGH ? LANES_FIRST : 0)
		if (near.away < BESIDE && Math.abs(near.askew) < SAME_WAY && worse < least) {
			least = worse
			found = { on: number, along: near.along, away: near.away, askew: near.askew }
		} else {
			// another street, or the other way
		}
	}
	return found
}

// where the car is now, on the path it was on or on the next of its route; undefined once it has left both
function followed(paths, way, state) {
	const here = nearest(paths[way.on], state, way.along - BACK, way.along + ON)
	const ends = here.along > paths[way.on].long - 1 && way.route.length > 0
	const there = ends ? nearest(paths[way.route[0]], state, 0, ON) : undefined
	const goes_on = there !== undefined && there.along > 0 && there.away <= here.away + 0.1
	const near = goes_on ? there : here
	const left = near.away > LEAVES || Math.abs(near.askew) > 90
	return left ? undefined : { on: goes_on ? way.route[0] : way.on, along: near.along, away: near.away, askew: near.askew }
}

// how far a way through a crossing turns, degrees, + to the right
function turn_of(path) {
	if (path.turned === undefined) {
		path.turned = turned_from(heading_at(path, 1), heading_at(path, path.x.length - 2))
	} else {
		// asked before
	}
	return path.turned
}

// the place so many metres on along a path and its route, into `place`
function place_ahead(paths, on, along, route, far) {
	let number = on
	let metres = along + far
	let index = 0
	while (metres > paths[number].long && index < route.length) {
		metres -= paths[number].long
		number = route[index]
		index += 1
	}
	point_on(paths[number], Math.min(metres, paths[number].long), place)
}

// how the car's way has to bend to come onto that way so many metres on, 1 / metres, + to the right
function bend_to(paths, on, along, route, state, far) {
	place_ahead(paths, on, along, route, far)
	const way = state.heading / DEGREES
	const x = place.x - state.place[0]
	const z = place.z - state.place[2]
	return 2 * (x * Math.cos(way) + z * Math.sin(way)) / Math.max(1, x * x + z * z)
}

// the paths after this one as far as `reach` metres on; at each crossing the one that `chosen` gives
function route_from(paths, on, along, reach, chosen) {
	const route = []
	let number = on
	let far = paths[on].long - along
	while (far < reach && paths[number].next.length > 0) {
		number = paths[number].next.length > 1 ? chosen(paths[number].next, route, far) : paths[number].next[0]
		route.push(number)
		far += paths[number].long
	}
	return route
}

// of several ways on the one that turns least
function straightest(paths, numbers) {
	return numbers.reduce((best, number) => Math.abs(turn_of(paths[number])) < Math.abs(turn_of(paths[best])) ? number : best, numbers[0])
}

// of several places to go to ([{ number, needs (the wheel it takes, -1 to 1) }]) the one the hands mean
function meant(paths, choices, hands, signal, kept) {
	const signalled = choices.filter((one) => signal !== 0 && turn_of(paths[one.number]) * signal > TURNS)
	let best = undefined
	let least = Infinity
	for (const { number, needs } of signalled.length > 0 ? signalled : choices) {
		const off = Math.abs(between(-1, needs, 1) - between(-1, hands * MEANT, 1)) - (number === kept ? KEEPS : 0)
		if (off < least) {
			least = off
			best = number
		} else {
			// the hands are nearer to another
		}
	}
	return best
}

// the way on the hands mean, chosen at the first crossing: straight on until the hands or the signal say more
function route_meant(paths, way, on, along, reach, state, driver, hands, most) {
	const far_on = MEANS + state.car.speed * MEANS_SECONDS
	let first = true
	return route_from(paths, on, along, reach, function choose(numbers, route, far) {
		const near = first && (far < far_on || driver.signal !== 0 && far < SIGNALLED)
		first = false
		const choices = near ? numbers.map((number) => ({ number, needs: Math.atan(bend_to(paths, on, along, [...route, number, ...paths[number].next.slice(0, 1)], state, far_on) * WHEELBASE) / most })) : []
		return near ? meant(paths, choices, hands, driver.signal, way.route[route.length]) : straightest(paths, numbers)
	})
}

// on a way through a crossing the hands may still mean another that begins at the same lane: { on, along, away }
function meant_again(paths, found, state, driver, hands, most) {
	const path = paths[found.on]
	const far_on = MEANS + state.car.speed * MEANS_SECONDS
	const others = path.kind === THROUGH && path.from >= 0 && paths[path.from].next.length > 1 ? paths[path.from].next : []
	const near = others.map((number) => ({ number, on: number, ...nearest(paths[number], state, 0, paths[number].long) })).filter((one) => one.away < STILL_MEANT && Math.abs(one.askew) < SAME_WAY && one.along < paths[one.number].long - 1)
	const choices = near.map((one) => ({ number: one.number, needs: Math.atan(bend_to(paths, one.number, one.along, paths[one.number].next.slice(0, 1), state, far_on) * WHEELBASE) / most }))
	const best = choices.length > 1 ? meant(paths, choices, hands, driver.signal, found.on) : found.on
	return near.find((one) => one.number === best) ?? found
}

// the way ahead as a car drives it: its places every PIECE metres, { x, z }, the first at the car
function even_way(paths, on, along, route, count) {
	const places = []
	for (let number = -EVENED; number <= count + EVENED; number += 1) {
		place_ahead(paths, on, along, route, number * PIECE)
		places.push({ x: place.x, z: place.z })
	}
	return places.slice(EVENED, places.length - EVENED).map(function middle(one, index) {
		const near = places.slice(index, index + 2 * EVENED + 1)
		return { x: near.reduce((sum, each) => sum + each.x, 0) / near.length, z: near.reduce((sum, each) => sum + each.z, 0) / near.length }
	})
}

// how hard the car has to brake for the bends before it, metres a second squared
function takes_for_bends(paths, on, along, route, speed, gas) {
	const pulls = PULLS + (PULLS_PRESSED - PULLS) * rising(gas, 0.6, 1)
	const count = Math.ceil(Math.min(FARTHEST, 10 + speed * speed / (2 * EASES_FROM)) / PIECE) + PIECES
	const places = even_way(paths, on, along, route, count)
	const headings = []
	let takes = 0
	for (let number = 1; number < places.length; number += 1) {
		const x = places[number].x - places[number - 1].x
		const z = places[number].z - places[number - 1].z
		// past the end of what is known it goes straight on
		headings.push(Math.hypot(x, z) > PIECE * 0.7 ? Math.atan2(x, -z) * DEGREES : headings[headings.length - 1] ?? 0)
		const first = headings.length - 1 - PIECES
		if (first >= 0) {
			const bend = Math.abs(turned_from(headings[first], headings[headings.length - 1])) / DEGREES / (PIECES * PIECE)
			takes = Math.max(takes, (speed * speed - pulls / Math.max(0.0001, bend)) / (2 * Math.max(0.6, first * PIECE)))
		} else {
			// not enough of it yet
		}
	}
	return takes
}

// the path the car is on now: the one it was on, or another that lies better where it has left the middle of that
function path_now(ways, way, state, looks) {
	const here = way.on === undefined ? undefined : followed(ways.paths, way, state)
	const strays = here === undefined || here.away > LOOKS_ASIDE || Math.abs(here.askew) > LOOKS_ASKEW
	const other = strays && looks ? looked_for(ways, state) : undefined
	const better = other !== undefined && (here === undefined || other.away + Math.abs(other.askew) * ASKEW + BETTER < here.away + Math.abs(here.askew) * ASKEW)
	return better ? other : here
}

export function way_step(way, ways, state, driver, delta, numbers) {
	const { speed, gear } = state.car
	const looks = way.waited >= LOOKS_EVERY
	const next = { ...way, slows: 0, eases: 0, helped: 0, waited: looks ? 0 : way.waited + delta }
	const found = ways !== undefined && gear === "D" && speed > 0.5 ? path_now(ways, way, state, looks) : undefined
	if (found !== undefined) {
		const { paths } = ways
		const most = front_most(speed, numbers)
		const reach = Math.min(FARTHEST, 10 + speed * speed / (2 * EASES_FROM)) + PIECE * PIECES
		next.hands = way.hands + (driver.wheel - way.hands) * (1 - Math.exp(-delta / BELIEVED))
		const { on, along, away } = meant_again(paths, found, state, driver, next.hands, most)
		Object.assign(next, { on, along, aside: away, route: route_meant(paths, way, on, along, reach, state, driver, next.hands, most) })
		const takes = numbers.bend_slows * takes_for_bends(paths, on, along, next.route, speed, driver.gas)
		next.eases = rising(takes, EASES_FROM, EASED)
		next.slows = takes > (way.slows > 0 ? BRAKES_UNTIL : BRAKES_FROM) ? Math.min(BRAKES_MOST, takes) : 0
		// led through the bend, as far as the hands go with it
		const bend = bend_to(paths, on, along, next.route, state, LOOK + speed * LOOK_SECONDS)
		const front = Math.atan(bend * WHEELBASE)
		const steers = driver.wheel * Math.sign(bend)
		const led = rising(Math.abs(bend), BEND, BEND_WHOLE) * rising(steers, STEERS, STEERS_WHOLE) * (1 - rising(steers - Math.abs(front) / most, MORE, MUCH_MORE)) * (1 - rising(away, BESIDE * 0.8, BESIDE * 1.2))
		next.leads = Math.max(led, way.leads - delta / FADES, 0)
		next.helped = Math.tan((front - driver.wheel * most) * next.leads * numbers.bend_leads) / WHEELBASE
	} else {
		Object.assign(next, { on: undefined, route: [], hands: driver.wheel, leads: 0 })
	}
	return next
}

export function slowed(driver, way, numbers) {
	return way.eases > 0 || way.slows > 0 ? { ...driver, gas: driver.gas * (1 - way.eases), brake: Math.max(driver.brake, pedal_for(way.slows, numbers)) } : driver
}
