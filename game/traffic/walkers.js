// game/traffic/walkers.js — the people who walk on the pavements round the player (1223-6). No drawing.
//
//   walkers_start(road, seed)               the people of one drive, the same for the same seed; road: road.js. Nobody is there
//                                           before the first step, which fills the pavements round the player
//   walkers_step(walkers, player, delta, most)    the same people, delta seconds later; player: the state of drive.js; most: how many
//                                           there are at most
//   walkers_drawn(walkers, there, all_kinds)    whether the city has their models (WALKER_MODEL: game/city/city.js movers_missing):
//                                           while it has none nobody walks, and nothing is worked out; all_kinds: whether it has
//                                           those who run or have something on wheels too (COMPANY_MODEL)
//   walkers_leave(walkers)                  who stands where walkers.closed(x, z) says something stands now is gone, his company with him;
//                                           nobody steps there (Bird's gates; left undefined: nothing)
//   kind_for(walkers, x, z, y)              the kind of ground there as one who walks takes it (road.js kinds)
//   walkers_seen(walkers, since)            who is to be drawn since seconds after the last step, as game/city/city.js takes them
//                                           (seen.movers): [{ part, place, heading, nose, colours, lamps, number, walk: { phase,
//                                           shown, size } }]
//
// How it works: a person is a place on the pavement, a way and a pace, and the direction he is bound for (course): along the street,
// one way or the other, kept until he comes to a corner. A few times a second each looks along some ways round that direction
// (look_round): how far the pavement reaches there, how much room it has, who comes towards him; he takes the best and turns to
// it, a little aside for a post or a person and back again. Where the pavement ends ahead he goes round the corner, and where a
// street opens beside him he often turns into it; never across a street. Every step is taken only onto pavement
// that holds no wall, post, parked car or other person (holds, apart), else he stands. Now and then one stops: at the kerb where the
// pavement ends, before a house, or just so. People come into being and go only where the player does not see it: beyond UNSEEN
// metres or behind a house, more of them where the pavements are broad and houses stand along them. The limbs are swung by the
// shader from the metres walked (city_shader.js WALKERS), so the feet do not slide.
// Half of them walk alone; the others come as two, three or four, with children, or run (company_of). One of a company leads and
// looks round as anyone alone does; the others keep their place beside him, or behind him where the pavement is narrow (keep_up).
import { kind_at, ground_at, street_at, PAVEMENT, GRASS, ROAD, SOLID } from "game/road/road.js"
import { chance, is_hidden } from "game/traffic/traffic_vehicles.js"

// how many are wanted within AWAY metres: the most (numbers.json people_most) where the pavements are broad among houses, this share of
// them where they are narrow and no house stands
const FEWEST = 0.5
// from here on one may come and go in sight; no one is kept further away than this; and none comes nearer than this even behind a house
const UNSEEN = 90
const AWAY = 112
const NEAREST = 35
// moved this far between two steps the player has begun somewhere else
const JUMP = 60
// tries to stand a new one a step, and at the start
const TRIES = 3
const TRIES_AT_START = 2500
// each looks round every so many steps, not all at the same one
const EVERY = 12
// how fast one gets going and stops, metres a second squared
const GAIN = 1.6
const BRAKE = 3.2
// radians a second one turns
const TURN_RATE = 2.4
// metres walked in one pair of steps by someone 1.75 metres tall (city_shader.js GAIT_STEP_PAIR)
const STEP_PAIR = 1.4
const RUN_STEP_PAIR = 1.95
// the ways looked along, radians from the way one goes; how far along each, metres; and how much a turn costs, metres of free
// pavement a radian
const TURNS = [0, 0.21, -0.21, 0.44, -0.44, 0.7, -0.7, 1.05, -1.05, 1.5, -1.5, 2.1, -2.1, Math.PI]
const AHEAD = [0.6, 1.2, 1.8, 2.6, 3.4, 4.2]
const TURN_COST = 1.5
// and how much going aside of one's direction does
const OFF_COURSE_COST = 0.8
// room wanted either side of the way, metres; a body's half breadth; and how near two people's middles may come
const ROOM = 0.45
const BODY = 0.2
const APART = 0.55
// two who would pass nearer than this in the next seconds step aside
const PASS = 0.8
// a street's lane this much along one's direction (radians) says which way the pavement runs
const ALONG_STREET = 0.6
// the first so many of TURNS go round something and leave one's direction as it is; they do while the pavement reaches this far
const ASIDE = 7
const GOES_ON = 1.8
// where no street says which way the pavement runs, one's direction follows it by this share at each look
const FOLLOWS = 0.2
// at a corner where a street opens beside him one turns into it this often; a street is another one from so much turn on (radians);
// and no two corners come within so many seconds
const CORNER_CHANCE = 0.5
const OTHER_STREET = 1.0
const BETWEEN_CORNERS = 9
// seconds one stands: at the kerb, before a house, just so; and how often, by chance at each look round
const KERB_SECONDS = [2, 7]
const HOUSE_SECONDS = [4, 13]
const IDLE_SECONDS = [3, 9]
const KERB_CHANCE = 0.3
const HOUSE_CHANCE = 0.004
const IDLE_CHANCE = 0.0012
// no one stops again sooner than this, seconds
const BETWEEN_STOPS = 25
// who could not take a step for so long turns back, seconds
const STUCK = 3
const RUNNER_STUCK = 0.5
// turning back takes this long, seconds; and the way one goes is worth this many metres of free pavement more than another
const TURN_BACK_SECONDS = 1.5
const KEEPS = 0.8
const STUCK_FOR_GOOD = 20
// a pavement is one to walk on when one can get this far from where one stands, metres, and it lies along a street somewhere; no
// more squares of a metre than this are asked
const FAR_ENOUGH = 55
const SQUARES_ASKED = 2600
// no more than so many come into being within so many metres of each other
const CROWD = 3
const CROWD_METRES = 14
// the answer holds for a square of so many metres; so many answers are kept
// a road file has pavements where so many of its cells are pavement for each that is road; past the middle of a lane by this
// much one is off it; and so many cells' kinds are kept
const PAVED_SHARE = 0.8
const LANE_HALF = 1.4
const PAVEMENT_BROAD = 3.6
const KINDS_MOST = 150000
const KNOWN = 5
const KNOWN_MOST = 3000
// the player's car, metres (drive.js has the same outline), with room round it
const CAR_HALF_LONG = 2.6
const CAR_HALF_WIDE = 1.25
const RADIANS = Math.PI / 180
const spot = { x: 0, z: 0 }
const NO_LAMPS = { brake: false, signal: 0, front: false }
// one of the models: a city that has it has them all
export const WALKER_MODEL = "person walk 1"

// and those who run, or have something on wheels: a pack made before them has none (walkers_drawn)
export const COMPANY_MODEL = "person walk run 1"

// the models (tools/city/people/people_walk.py): how tall each is stood, from and to, of 1.75 metres;
// share: how many of a hundred
const GROWN = [
	{ part: "person walk 1", small: 0.98, tall: 1.06, share: 13 }, { part: "person walk 2", small: 0.9, tall: 0.98, share: 12 },
	{ part: "person walk 3", small: 0.96, tall: 1.04, share: 11 }, { part: "person walk 4", small: 0.91, tall: 1.0, share: 12 },
	{ part: "person walk 5", small: 0.94, tall: 1.04, share: 11 }, { part: "person walk 6", small: 0.9, tall: 0.98, share: 11 },
	{ part: "person walk 7", small: 0.96, tall: 1.05, share: 10 }, { part: "person walk 8", small: 0.95, tall: 1.06, share: 10 },
]
const CHILDREN = [{ part: "person walk 9", small: 0.62, tall: 0.76, share: 1 }, { part: "person walk 10", small: 0.6, tall: 0.72, share: 1 }]
// the others (people_street.py): runs: with the gait of one who runs; ahead: metres before one to the middle of what one pushes
const PACKED = { part: "person walk backpack", small: 0.93, tall: 1.05, share: 14 }
const RUNNERS = [
	{ part: "person walk run 1", small: 0.97, tall: 1.05, share: 4, runs: true }, { part: "person walk run 2", small: 0.91, tall: 0.99, share: 4, runs: true },
	{ part: "person walk run 3", small: 0.97, tall: 1.05, share: 3, runs: true },
]
const ROLLERS = [
	{ part: "person walk suitcase 1", small: 1, tall: 1, share: 3 }, { part: "person walk suitcase 2", small: 1, tall: 1, share: 3 }, { part: "person walk trolley", small: 0.95, tall: 0.95, share: 3 },
	{ part: "person walk pram 1", small: 0.98, tall: 0.98, share: 3, ahead: 1 }, { part: "person walk pram 2", small: 1.03, tall: 1.03, share: 2, ahead: 1 },
]
// who comes along together, by chance: alone, two, three or four, with children, running, with something on wheels
const COMPANIES = [["alone", 50], ["couple", 21], ["group", 8], ["family", 7], ["runs", 12], ["rolls", 7]]
// how fast they go, metres a second, by chance: those who take their time, most, those in a hurry; and those who run
const PACES = [[[0.75, 1.02], 15], [[1.1, 1.5], 60], [[1.62, 2.05], 25]]
const RUN_PACE = [2.4, 2.9]
// where the others of a company walk, from who leads it: metres to his right (or to his left) and behind him; and one behind the
// other where the pavement is narrow
const SLOTS = [[0.64, 0], [0.05, 1], [0.7, 1.05]]
const FILE = 0.95
// two of one company come this near; who has lost the others by so many metres goes alone
const TOGETHER = 0.45
const LOST = 9
// who leads goes so much slower, for a second, while one of them is this far from him, metres
const WAITED_FOR = 1.9
const EASES = 0.45
// who goes round something on his way to his place does it so many seconds, longer than until he looks again
const ROUND_SECONDS = 0.3
const CLOSELY = [0.02, 0.12, 0.24, 0.36, 0.48]
// how far ahead of his place beside the leader one of the company looks, how hard he makes up a gap, and how much faster he may go
const LOOKS_ON = 1.8
const CATCHES_UP = 1.1
const FASTER = 0.6
// what each wears, muted: the top, the bottom, the hair, and a second colour (a hat, a trim)
const TOPS = ["#2b2d33", "#3a3f4a", "#4a5a6b", "#5c4a3c", "#6b6f58", "#7a4a3a", "#8a8478", "#b8b2a4", "#27324a", "#4d3b4f", "#6e2f2c", "#39463a", "#c9c3b4", "#566a7a", "#8c7a5a", "#a3564a"]
const BOTTOMS = ["#1f2023", "#2b2d33", "#27324a", "#3b3f4a", "#4a4a4a", "#5a5347", "#6d6a62", "#33415c", "#8a8170"]
const HAIRS = ["#1d1a18", "#2e241d", "#3a2c22", "#5a4330", "#6a5236", "#8a7350", "#a8a29a", "#c9c4ba", "#b9925a", "#4a2f22"]
const SECONDS = ["#2b2d33", "#8a8478", "#c8c2b4", "#27324a", "#6e2f2c", "#39463a", "#5c4a3c"]

export function walkers_start(road, seed) {
	return {
		road, seed: Math.floor((seed ?? 1) * 104729 + 17) | 0, time: 0, tick: 0, people: [], made: 0, companies: 0, fresh: true, drawn: true, all_kinds: true,
		// how broad and built the pavements round here are, 0 to 1, and how many people that asks for
		busy: 0.5, wanted: 0,
		player: { x: 0, y: 0, z: 0, way_x: 0, way_z: -1, speed: 0 },
		// what stopped the last look along a way
		met: PAVEMENT,
		closed: undefined,
		// a street given to those who walk though the road file has a lane there: walks(x, z) says where (Bird's Drottninggatan)
		walks: undefined,
		// whether the road file has pavements here, and where it has none the kind of each cell asked so far
		paved: true, kinds: new Map(),
		// whether the pavement leads on, by the square of KNOWN metres it was asked in: asking is dear
		known: new Map(),
	}
}

// a number between two by the drive's chance
function between(walkers, [low, high]) {
	return low + (high - low) * chance(walkers)
}

function one_of(walkers, list) {
	return list[Math.floor(chance(walkers) * list.length)]
}

// a colour "#rrggbb" as three bytes, a little lighter or darker
function painted(colour, shade) {
	return [1, 3, 5].map((from) => Math.min(255, Math.round(parseInt(colour.slice(from, from + 2), 16) * shade)))
}

// the angle from one way to another, -π to π
function turn_from(way, other) {
	const turn = (other - way) % (2 * Math.PI)
	return turn > Math.PI ? turn - 2 * Math.PI : turn < -Math.PI ? turn + 2 * Math.PI : turn
}

// whether a place lies past the kerb of the street it is on: between it and the middle of the nearest lane runs a kerb's line. In a
// city whose road file knows no pavements (the kerb is a thin line of grass or stone there, and all else road) that is the pavement
function past_kerb(walkers, x, z, y) {
	const { road } = walkers
	const one = street_at(road, x, z, 0, y)
	const other = street_at(road, x, z, 180, y)
	const street = one === undefined || other !== undefined && other.away < one.away ? other : one
	let found = false
	if (street !== undefined && street.away > LANE_HALF) {
		// two lines side by side: a kerb drawn askew, one cell thin, lets a single one slip through between two of its cells
		const steps = Math.ceil(street.away / 0.3)
		const aside_x = (z - street.lane.z) / street.away * 0.25
		const aside_z = -(x - street.lane.x) / street.away * 0.25
		let kerb = 0
		for (let step = 1; step < steps && !found; step += 1) {
			const at_x = street.lane.x + (x - street.lane.x) * step / steps
			const at_z = street.lane.z + (z - street.lane.z) * step / steps
			const kind = kind_at(road, at_x + aside_x, at_z + aside_z, y)
			const other = kind_at(road, at_x - aside_x, at_z - aside_z, y)
			found = kind === PAVEMENT || kind === GRASS || other === PAVEMENT || other === GRASS
			kerb = step / steps * street.away
		}
		// the pavement is the first metres past the kerb; behind it lie forecourts and yards
		found = found && street.away - kerb < PAVEMENT_BROAD
	} else {
		// on the carriageway, or far from every street: a yard, a car park
	}
	return found
}

// what the ground is at a place, for one who walks: the road file's kind, but in a city without pavements in its file the road
// past the kerb is pavement. Asked once for each cell of half a metre
export function kind_for(walkers, x, z, y) {
	let kind = 0
	if (walkers.paved) {
		kind = kind_at(walkers.road, x, z, y)
		kind = kind === ROAD && walkers.walks !== undefined && walkers.walks(x, z) ? PAVEMENT : kind
	} else {
		const key = (Math.floor(x * 2) + 32768) * 65536 + Math.floor(z * 2) + 32768 + Math.round((y ?? 0) / 4) * 4294967296
		const known = walkers.kinds.get(key)
		if (known === undefined) {
			const raw = kind_at(walkers.road, x, z, y)
			kind = raw === ROAD && past_kerb(walkers, x, z, y) ? PAVEMENT : raw
			if (walkers.kinds.size >= KINDS_MOST) {
				walkers.kinds.clear()
			} else {
				// there is room
			}
			walkers.kinds.set(key, kind)
		} else {
			kind = known
		}
	}
	return kind
}

// whether the road file has pavements round the player: else they are found past the kerbs
function look_for_pavements(walkers) {
	const { player, road } = walkers
	let pavement = 0
	let street = 0
	for (let number = 0; number < 400; number += 1) {
		const kind = kind_at(road, player.x + (chance(walkers) - 0.5) * 2 * AWAY, player.z + (chance(walkers) - 0.5) * 2 * AWAY, player.y)
		pavement += kind === PAVEMENT ? 1 : 0
		street += kind === ROAD ? 1 : 0
	}
	walkers.paved = pavement > street * PAVED_SHARE
	walkers.kinds.clear()
	walkers.known.clear()
}

function is_pavement(walkers, x, z, y) {
	return kind_for(walkers, x, z, y) === PAVEMENT
}

// whether a body may stand there: pavement under its middle, and under its edges pavement or grass
function holds(walkers, x, z, y) {
	const { road } = walkers
	let answer = kind_for(walkers, x, z, y) === PAVEMENT && (walkers.closed === undefined || !walkers.closed(x, z))
	for (let corner = 0; corner < 4 && answer; corner += 1) {
		const kind = kind_for(walkers, x + (corner % 2 === 0 ? BODY : -BODY), z + (corner < 2 ? BODY : -BODY), y)
		answer = kind === PAVEMENT || kind === GRASS
	}
	return answer
}

// whether a place lies in the player's car
function in_car(walkers, x, z) {
	const { player } = walkers
	const across = x - player.x
	const deep = z - player.z
	return Math.abs(across * player.way_x + deep * player.way_z) < CAR_HALF_LONG && Math.abs(deep * player.way_x - across * player.way_z) < CAR_HALF_WIDE
}

// how far the pavement reaches from a place along a way, metres; with room: free on both sides too. walkers.met: what ended it
function reach_along(walkers, person, way_x, way_z, room) {
	let reach = 0
	let free = true
	walkers.met = PAVEMENT
	for (let index = 0; index < AHEAD.length && free; index += 1) {
		const far = AHEAD[index]
		const x = person.x + way_x * far
		const z = person.z + way_z * far
		const kind = kind_for(walkers, x, z, person.y)
		// the first step has to hold a whole body, as every step taken has to
		free = kind === PAVEMENT && !in_car(walkers, x, z) && (index > 0 || holds(walkers, x, z, person.y) && holds(walkers, person.x + way_x * far / 2, person.z + way_z * far / 2, person.y))
		if (free && room) {
			free = is_pavement(walkers, x - way_z * ROOM, z + way_x * ROOM, person.y) && is_pavement(walkers, x + way_z * ROOM, z - way_x * ROOM, person.y)
		} else {
			// the middle alone counts, or it is not free
		}
		if (free) {
			reach = far
		} else {
			walkers.met = kind
		}
	}
	return reach
}

// how much going a way at one's pace brings one into others' way in the next seconds, metres of free pavement it is worth less
function in_the_way(walkers, person, way_x, way_z) {
	let cost = 0
	for (const other of walkers.people) {
		const across = other.x - person.x
		const deep = other.z - person.z
		if (other !== person && other.company !== person.company && Math.abs(across) < 5 && Math.abs(deep) < 5) {
			for (let look = 1; look <= 3; look += 1) {
				const time = look * 0.7
				const gap = Math.hypot(across + (other.way_x * other.speed - way_x * person.pace) * time, deep + (other.way_z * other.speed - way_z * person.pace) * time)
				cost += gap < PASS ? (4 - look) * 1.4 : 0
			}
		} else {
			// himself, one of his company, or far away
		}
	}
	return cost
}

// the way the street nearest to one runs, taken the way that is nearest to a direction; undefined where none is near
function street_beside(walkers, person, way) {
	const heading = way / RADIANS
	const one = street_at(walkers.road, person.x, person.z, heading, person.y)
	const other = street_at(walkers.road, person.x, person.z, heading + 180, person.y)
	const street = one === undefined || other !== undefined && other.away < one.away ? other : one
	let answer = undefined
	if (street !== undefined) {
		const along = turn_from(way, street.lane.heading * RADIANS)
		answer = way + (Math.abs(along) > Math.PI / 2 ? turn_from(way, street.lane.heading * RADIANS + Math.PI) : along)
	} else {
		// a square, a yard, a path
	}
	return answer
}

// the direction one is bound for where he walks now: along his street, as it bends
function course_of(walkers, person) {
	const street = street_beside(walkers, person, person.course)
	person.beside = street !== undefined && Math.abs(turn_from(person.course, street)) < ALONG_STREET
	return person.beside ? street : person.course
}

// where another street opens beside him he turns into it, by chance: once at each corner
function turn_the_corner(walkers, person) {
	const street = street_beside(walkers, person, person.course)
	const turn = street === undefined ? 0 : turn_from(person.course, street)
	if (Math.abs(turn) > OTHER_STREET && walkers.time - person.cornered_at > BETWEEN_CORNERS) {
		person.cornered_at = walkers.time
		// the way to the side he can go: the pavement of the other street, away from its crossing
		const sides = [person.course + turn, person.course + turn + Math.PI].filter((way) => reach_along(walkers, person, Math.sin(way), -Math.cos(way), true) === AHEAD[AHEAD.length - 1])
		if (sides.length > 0 && chance(walkers) < CORNER_CHANCE) {
			person.course = sides[Math.floor(chance(walkers) * sides.length)]
		} else {
			// goes on as he was bound
		}
	} else {
		// no corner, or one he has decided at
	}
}

// whether a house stands within a few metres on one side (1 right, -1 left of the way): a wall and more wall behind it
function house_beside(walkers, person, side) {
	const across_x = -person.way_z * side
	const across_z = person.way_x * side
	let found = false
	let free = true
	for (let far = 1; far <= 3 && free && !found; far += 0.5) {
		const kind = kind_for(walkers, person.x + across_x * far, person.z + across_z * far, person.y)
		found = kind === SOLID && kind_for(walkers, person.x + across_x * (far + 1.5), person.z + across_z * (far + 1.5), person.y) === SOLID && kind_for(walkers, person.x + across_x * (far + 3), person.z + across_z * (far + 3), person.y) === SOLID
		free = kind === PAVEMENT
	}
	return found
}

function stop(walkers, person, seconds, faces) {
	person.waits = between(walkers, seconds)
	person.faces = faces
}

// now and then one stops: at the kerb where the pavement ends at a street, before a house, or just so
function stop_by_chance(walkers, person, ahead, met) {
	if (walkers.time - person.stopped_at > BETWEEN_STOPS && person.speed > 0.5 && person.runs === false) {
		const dice = chance(walkers)
		if (ahead < 2 && met === ROAD) {
			if (dice < KERB_CHANCE) {
				stop(walkers, person, KERB_SECONDS, person.way)
			} else {
				// goes round the corner at once
			}
			person.stopped_at = walkers.time
		} else if (dice < HOUSE_CHANCE) {
			const side = chance(walkers) < 0.5 ? 1 : -1
			if (house_beside(walkers, person, side)) {
				stop(walkers, person, HOUSE_SECONDS, person.way + side * Math.PI / 2)
				person.stopped_at = walkers.time
			} else {
				// nothing to look at there
			}
		} else if (dice < HOUSE_CHANCE + IDLE_CHANCE) {
			stop(walkers, person, IDLE_SECONDS, person.way)
			person.stopped_at = walkers.time
		} else {
			// walks on
		}
	} else {
		// stopped not long ago, stands, or runs
	}
}

// the way one takes from here: the one with the most free pavement that costs the least turning and is in no one's way
function look_round(walkers, person) {
	if (person.waits > 0) {
		// stands and looks
	} else if (walkers.time < person.sure_until) {
		// turns back, and does not ask again until he has
	} else if (person.stuck > (person.runs ? RUNNER_STUCK : STUCK)) {
		person.wanted = person.way + Math.PI
		person.course = person.wanted
		person.free = true
		person.stuck = 0
		person.sure_until = walkers.time + TURN_BACK_SECONDS
	} else {
		turn_the_corner(walkers, person)
		const base = course_of(walkers, person)
		let best = person.way
		let best_worth = -Infinity
		let best_reach = 0
		let ahead = 0
		let met = PAVEMENT
		let found = false
		let turned = 0
		for (let index = 0; index < TURNS.length && !found; index += 1) {
			// a little aside does while the pavement goes on there; round a corner only where it does not
			found = index === ASIDE && best_reach >= GOES_ON
			const way = base + TURNS[index]
			const way_x = Math.sin(way)
			const way_z = -Math.cos(way)
			// who could not take his last steps looks closely: a post is thinner than the steps a way is looked along in
			const open = !found && (person.stuck < 0.2 || CLOSELY.every((far) => holds(walkers, person.x + way_x * far, person.z + way_z * far, person.y) && apart(walkers, person, person.x + way_x * far, person.z + way_z * far)))
			const reach = open ? reach_along(walkers, person, way_x, way_z, false) : 0
			if (index === 0) {
				ahead = reach
				met = walkers.met
			} else {
				// only straight on says what lies ahead
			}
			if (reach > 0) {
				const roomy = reach_along(walkers, person, way_x, way_z, true)
				const others = in_the_way(walkers, person, way_x, way_z)
				// the way chosen before is worth a little more, so no one sways between two
				const worth = reach + roomy * 0.7 - Math.abs(turn_from(person.way, way)) * TURN_COST - (index < ASIDE ? Math.abs(TURNS[index]) * OFF_COURSE_COST : 0) - others + (Math.abs(turn_from(person.wanted, way)) < 0.25 ? KEEPS : 0)
				// straight on with all the room there is: no other way is asked
				found = index === 0 && roomy === AHEAD[AHEAD.length - 1] && others === 0
				if (worth > best_worth) {
					best = way
					best_worth = worth
					best_reach = reach
					turned = index
				} else {
					// a better one is known
				}
			} else {
				// no step that way
			}
		}
		if (turned >= ASIDE) {
			// round the corner, a quarter or back, however slantwise the first step is; the street there says it closer (course_of)
			const turn = turn_from(base, best)
			person.course = base + (Math.abs(turn) > 2.3 ? Math.PI : Math.sign(turn) * Math.PI / 2)
			person.cornered_at = walkers.time
		} else {
			person.course = person.beside ? base : base + turn_from(base, best) * FOLLOWS
		}
		// who turns right round does it without asking again on the way
		person.sure_until = Math.abs(turn_from(person.way, best)) > 2 ? walkers.time + TURN_BACK_SECONDS : person.sure_until
		person.wanted = best
		person.free = best_reach > 0
		stop_by_chance(walkers, person, ahead, met)
	}
}

// whether a step to a place brings one no nearer to anyone who is already too near, nor into the player's car
function apart(walkers, person, x, z) {
	let answer = !in_car(walkers, x, z) || in_car(walkers, person.x, person.z)
	for (const other of walkers.people) {
		if (other !== person && answer) {
			const gap = Math.hypot(other.x - x, other.z - z)
			answer = gap > (other.company === person.company ? TOGETHER : APART) || gap > Math.hypot(other.x - person.x, other.z - person.z)
		} else {
			// himself
		}
	}
	return answer
}

function move(walkers, person, delta) {
	const standing = person.waits > 0
	const turn = turn_from(person.way, standing ? person.faces : person.wanted)
	person.way += Math.max(-TURN_RATE * delta, Math.min(TURN_RATE * delta, turn))
	person.way_x = Math.sin(person.way)
	person.way_z = -Math.cos(person.way)
	// who has to turn far does it on the spot
	const wanted = standing || !person.free ? 0 : (person.leader !== undefined ? person.keeps_up : walkers.time < person.eases_until ? person.pace * EASES : person.pace) * Math.max(0, Math.cos(turn * 1.2)) * (Math.abs(turn) > 1.3 ? 0 : 1)
	person.speed += Math.max(-BRAKE * delta, Math.min(GAIN * delta, wanted - person.speed))
	const step = person.speed * delta
	if (step > 0) {
		const x = person.x + person.way_x * step
		const z = person.z + person.way_z * step
		// what one pushes has to have room too, where it had some before
		const pushes = person.ahead === 0 || is_pavement(walkers, x + person.way_x * person.ahead, z + person.way_z * person.ahead, person.y)
			|| !is_pavement(walkers, person.x + person.way_x * person.ahead, person.z + person.way_z * person.ahead, person.y)
		if (pushes && holds(walkers, x, z, person.y) && apart(walkers, person, x, z)) {
			person.x = x
			person.z = z
			person.y = ground_at(walkers.road, x, z, person.y)
			person.walked += step
			person.stuck = 0
		} else {
			person.speed = 0
			person.stuck += delta
		}
	} else if (!standing) {
		person.stuck += delta
	} else {
		// stands because he wants to
	}
	person.shown += Math.max(-delta * 3, Math.min(delta * 3, (person.speed > 0.25 ? 1 : 0) - person.shown))
	if (standing) {
		person.waits -= delta
		person.stopped_at = walkers.time
	} else {
		// walks
	}
}

// leads_on, asked once for each few metres
function leads_on_known(walkers, x, z, y) {
	const key = (Math.floor(x / KNOWN) + 8192) * 16384 + Math.floor(z / KNOWN) + 8192 + Math.round(y / 4) * 268435456
	let answer = walkers.known.get(key)
	if (answer === undefined) {
		if (walkers.known.size >= KNOWN_MOST) {
			walkers.known.clear()
		} else {
			// there is room
		}
		answer = leads_on(walkers, x, z, y)
		walkers.known.set(key, answer)
	} else {
		// asked before
	}
	return answer
}

// whether the pavement at a place leads somewhere: one gets FAR_ENOUGH from it on pavement, and a street runs along it. A traffic
// island does not, nor a yard inside a block of houses
function leads_on(walkers, x, z, y) {
	const from_x = Math.floor(x) + 0.5
	const from_z = Math.floor(z) + 0.5
	const asked = new Set([0])
	const waiting = [0, 0]
	let far = false
	let street = false
	for (let index = 0; index < waiting.length && !(far && street) && asked.size < SQUARES_ASKED; index += 2) {
		const column = waiting[index]
		const row = waiting[index + 1]
		far = far || Math.abs(column) >= FAR_ENOUGH || Math.abs(row) >= FAR_ENOUGH
		for (let side = 0; side < 4; side += 1) {
			const next_column = column + (side === 0 ? 1 : side === 1 ? -1 : 0)
			const next_row = row + (side === 2 ? 1 : side === 3 ? -1 : 0)
			const key = next_column * 4096 + next_row
			if (!asked.has(key)) {
				const kind = kind_for(walkers, from_x + next_column, from_z + next_row, y)
				asked.add(key)
				street = street || kind === ROAD
				if (kind === PAVEMENT) {
					waiting.push(next_column, next_row)
				} else {
					// the pavement ends there
				}
			} else {
				// asked before
			}
		}
	}
	return far && street
}

// how broad the pavement is at a place and whether houses stand along it, 0 to 1: across it one meets a kerb or a wall soonest.
// -1 where a kerb lies on both sides: an island or a strip between two carriageways, where nobody walks
function busy_at(walkers, x, z, y) {
	let narrowest = 12
	let houses = 0
	let kerbs = 0
	for (let line = 0; line < 4; line += 1) {
		const way_x = Math.sin(line * Math.PI / 4)
		const way_z = Math.cos(line * Math.PI / 4)
		let broad = 0
		let walled = 0
		let streets = 0
		for (const side of [1, -1]) {
			let far = 0.5
			let kind = PAVEMENT
			while (far < 6 && kind === PAVEMENT) {
				kind = kind_for(walkers, x + way_x * far * side, z + way_z * far * side, y)
				far += 0.5
			}
			broad += far - 0.5
			walled += kind === SOLID ? 1 : 0
			streets += kind === ROAD ? 1 : 0
		}
		if (broad < narrowest) {
			narrowest = broad
			houses = walled
			kerbs = streets
		} else {
			// broader this way
		}
	}
	return kerbs === 2 ? -1 : Math.min(1, Math.max(0, (narrowest - 1.5) / 5) * 0.7 + (houses > 0 ? 0.3 : 0) + (houses > 0 && narrowest > 3 ? 0.15 : 0))
}

// one of the choices [what, share] or kinds by their shares
function chosen(walkers, choices, share_of) {
	let left = chance(walkers) * choices.reduce((sum, one) => sum + share_of(one), 0)
	let found = choices[0]
	let done = false
	for (const one of choices) {
		if (!done) {
			found = one
			left -= share_of(one)
			done = left <= 0
		} else {
			// chosen before
		}
	}
	return found
}

function make_person(walkers, kind, x, z, y, pace) {
	const size = between(walkers, [kind.small, kind.tall])
	const way = chance(walkers) * 2 * Math.PI
	const shade = 0.9 + chance(walkers) * 0.2
	const step_pair = (kind.runs === true ? RUN_STEP_PAIR : STEP_PAIR) * size
	walkers.made += 1
	return {
		number: walkers.made, part: kind.part, size, x, y, z, way, way_x: Math.sin(way), way_z: -Math.cos(way), wanted: way, faces: way,
		// the direction he is bound for, whether a street runs along it here, and when he last came to a corner
		course: way, beside: false, cornered_at: walkers.time,
		// a child's legs are shorter, and so is its step
		pace: pace * (0.55 + 0.45 * size), speed: 0, free: true, step_pair, walked: chance(walkers) * step_pair, shown: 0,
		runs: kind.runs === true, ahead: kind.ahead ?? 0,
		// who walks together has one number; who follows whom, in which place, in a file or beside him, and how fast to keep up
		company: 0, leader: undefined, slot: 0, side: 1, files: false, keeps_up: 0, eases_until: 0, round: 0, round_until: 0,
		waits: 0, sure_until: 0, stopped_at: walkers.time - chance(walkers) * BETWEEN_STOPS, stuck: 0,
		colours: [painted(one_of(walkers, TOPS), shade), painted(one_of(walkers, BOTTOMS), shade), painted(one_of(walkers, HAIRS), 1), painted(one_of(walkers, SECONDS), shade)],
	}
}

// the kinds of those who come along together, the one who leads first, and their pace
function company_of(walkers) {
	const all = walkers.all_kinds ? [...GROWN, PACKED] : GROWN
	// no two of a company are of one kind
	const taken = []
	function another(kinds) {
		const kind = chosen(walkers, kinds.filter((one) => !taken.includes(one)), (one) => one.share)
		taken.push(kind)
		return kind
	}
	const grown = () => another(all)
	const child = () => chosen(walkers, CHILDREN, (kind) => kind.share)
	const [who] = chosen(walkers, walkers.all_kinds ? COMPANIES : COMPANIES.slice(0, 4), (one) => one[1])
	const pace = between(walkers, chosen(walkers, PACES, (one) => one[1])[0])
	// who walks together takes his time
	const slowly = Math.min(1.35, pace)
	let answer = { kinds: [grown()], pace }
	if (who === "couple") {
		answer = { kinds: [grown(), grown()], pace: slowly }
	} else if (who === "group") {
		answer = { kinds: chance(walkers) < 0.6 ? [grown(), grown(), grown()] : [grown(), grown(), grown(), grown()], pace: slowly }
	} else if (who === "family") {
		answer = { kinds: chance(walkers) < 0.5 ? [grown(), child()] : [grown(), chance(walkers) < 0.5 ? grown() : child(), child()], pace: Math.min(1.15, pace) }
	} else if (who === "runs") {
		const runner = () => another(RUNNERS)
		answer = { kinds: chance(walkers) < 0.8 ? [runner()] : [runner(), runner()], pace: between(walkers, RUN_PACE) }
	} else if (who === "rolls") {
		const roller = chosen(walkers, ROLLERS, (kind) => kind.share)
		answer = { kinds: chance(walkers) < 0.7 ? [roller] : [roller, grown()], pace: roller.ahead === undefined ? Math.min(1.5, pace) : slowly }
	} else {
		// alone
	}
	return answer
}

// the place of one of a company beside its leader, or behind him where the pavement is narrow: x, z into out
function place_in(person, files, out) {
	const { leader } = person
	const [across, behind] = files ? [0.08 * person.side, FILE * (person.slot + 1)] : [SLOTS[person.slot][0] * person.side, SLOTS[person.slot][1]]
	out.x = leader.x - leader.way_z * across - leader.way_x * behind
	out.z = leader.z + leader.way_x * across - leader.way_z * behind
}

// where one of a company goes: to his place, looked at a little ahead of it, faster while he is behind and slower when before it
function keep_up(walkers, person) {
	const { leader } = person
	place_in(person, person.files, spot)
	const across = spot.x - person.x
	const deep = spot.z - person.z
	const far = Math.hypot(across, deep)
	const along = across * leader.way_x + deep * leader.way_z
	person.free = true
	person.wanted = walkers.time < person.round_until ? person.round : Math.atan2(across + leader.way_x * LOOKS_ON, -(deep + leader.way_z * LOOKS_ON))
	person.keeps_up = Math.max(0, Math.min(leader.pace + FASTER, leader.speed + along * CATCHES_UP))
	if (leader.waits > 0 && leader.speed < 0.3 && far < 0.5) {
		// they stand together, and he looks at who leads
		person.waits = 0.3
		person.faces = Math.atan2(leader.x - person.x, person.z - leader.z)
	} else {
		person.waits = 0
	}
}

// whether there is room beside the leader; and who has lost him goes alone
function look_for_leader(walkers, person) {
	const { leader } = person
	if (Math.hypot(leader.x - person.x, leader.z - person.z) > LOST || !walkers.people.includes(leader)) {
		person.leader = undefined
		person.company = -person.number
		person.waits = 0
	} else {
		place_in(person, false, spot)
		leader.eases_until = Math.hypot(leader.x - person.x, leader.z - person.z) > WAITED_FOR + person.slot * 0.5 ? walkers.time + 1 : leader.eases_until
		person.files = !(holds(walkers, spot.x, spot.z, person.y) && is_pavement(walkers, spot.x + leader.way_x, spot.z + leader.way_z, person.y))
		go_round(walkers, person)
	}
}

// what stands between one of a company and his place, a post or the corner of a house, is gone round: the way nearest to the straight
// one that leads on, until he looks again
function go_round(walkers, person) {
	const { leader } = person
	place_in(person, person.files, spot)
	const straight = Math.atan2(spot.x - person.x + leader.way_x * LOOKS_ON, -(spot.z - person.z + leader.way_z * LOOKS_ON))
	const needed = person.stuck > 0.2 ? AHEAD[2] : AHEAD[1]
	let best = 0
	let best_worth = -Infinity
	let found = false
	for (let index = 0; index < TURNS.length && !found; index += 1) {
		const way = straight + TURNS[index]
		const way_x = Math.sin(way)
		const way_z = -Math.cos(way)
		// a post is thinner than the steps the way is looked along in: the first ones are looked at closely
		const first = CLOSELY.every((far) => holds(walkers, person.x + way_x * far, person.z + way_z * far, person.y))
		const reach = first ? Math.min(needed, reach_along(walkers, person, way_x, way_z, false)) : 0
		const worth = reach - Math.abs(TURNS[index]) * 0.6
		found = index === 0 && reach >= needed && person.stuck < 0.2
		if (reach > 0 && worth > best_worth) {
			best = way
			best_worth = worth
		} else {
			// no step that way, or a better one is known
		}
	}
	if (!found && best_worth > -Infinity) {
		person.round = best
		person.round_until = walkers.time + ROUND_SECONDS
	} else {
		// straight on, or shut in
	}
}

// those of a company who find room there are set down round its leader
function stand_company(walkers, leader, kinds, pace) {
	const side = chance(walkers) < 0.5 ? 1 : -1
	walkers.companies += 1
	leader.company = walkers.companies
	walkers.people.push(leader)
	kinds.forEach(function stand_beside(kind, slot) {
		const person = make_person(walkers, kind, leader.x, leader.z, leader.y, pace)
		person.leader = leader
		person.company = leader.company
		person.slot = slot
		person.side = side
		place_in(person, false, spot)
		person.files = !holds(walkers, spot.x, spot.z, leader.y)
		place_in(person, person.files, spot)
		if (holds(walkers, spot.x, spot.z, leader.y)) {
			person.x = spot.x
			person.z = spot.z
			person.y = ground_at(walkers.road, spot.x, spot.z, leader.y)
			person.way = leader.way
			person.way_x = leader.way_x
			person.way_z = leader.way_z
			person.speed = leader.speed
			person.shown = leader.shown
			walkers.people.push(person)
		} else {
			// no room for him: he did not come along
		}
	})
}

// one try to stand somebody on a pavement where the player does not see it; anywhere: at the start, all round him
function try_one(walkers, anywhere) {
	const { player } = walkers
	// mostly beyond what is seen, where the player drives to rather than where he comes from; some behind the houses nearer by
	const beyond = anywhere || chance(walkers) < 0.65
	const far = anywhere ? Math.sqrt(chance(walkers)) * (AWAY - 4) : beyond ? UNSEEN + chance(walkers) * (AWAY - 4 - UNSEEN) : NEAREST + chance(walkers) * (UNSEEN - NEAREST)
	const ahead = !anywhere && player.speed > 3 && chance(walkers) < 0.6
	const way = ahead ? Math.atan2(player.way_x, -player.way_z) + (chance(walkers) - 0.5) * 2 : chance(walkers) * 2 * Math.PI
	const x = player.x + Math.sin(way) * far
	const z = player.z - Math.cos(way) * far
	if (is_pavement(walkers, x, z, player.y) && far > 6) {
		const y = ground_at(walkers.road, x, z, player.y)
		let free = holds(walkers, x, z, y) && is_pavement(walkers, x + ROOM, z, y) && is_pavement(walkers, x - ROOM, z, y) && is_pavement(walkers, x, z + ROOM, y) && is_pavement(walkers, x, z - ROOM, y)
		let crowd = 0
		for (const other of walkers.people) {
			const gap = Math.hypot(other.x - x, other.z - z)
			free = free && gap > 2.5
			crowd += gap < CROWD_METRES ? 1 : 0
		}
		free = free && crowd < CROWD
		if (free && (anywhere || far > UNSEEN || is_hidden(walkers, x, z)) && leads_on_known(walkers, x, z, y)) {
			const busy = busy_at(walkers, x, z, y)
			walkers.busy += busy < 0 ? 0 : (busy - walkers.busy) * 0.04
			if (busy >= 0 && chance(walkers) < 0.25 + 0.75 * busy) {
				const { kinds, pace } = company_of(walkers)
				const person = make_person(walkers, kinds[0], x, z, y, pace)
				// already on his way when he is first seen, one way or the other along his street
				person.course = street_beside(walkers, person, person.way) ?? person.way
				look_round(walkers, person)
				person.way = person.wanted
				person.way_x = Math.sin(person.way)
				person.way_z = -Math.cos(person.way)
				person.speed = person.free ? person.pace : 0
				person.shown = person.free ? 1 : 0
				stand_company(walkers, person, kinds.slice(1), pace)
			} else {
				// few walk on a pavement like this
			}
		} else {
			// no room, in sight, or a pavement that leads nowhere
		}
	} else {
		// no pavement there
	}
}

// those who are far away go, and new ones come until as many are there as the pavements near by ask for
function people_pavements(walkers) {
	const { player } = walkers
	// who is far away goes, and who has had no way on for long once nobody sees it
	walkers.people = walkers.people.filter((person) => Math.hypot(person.x - player.x, person.z - player.z) < AWAY && (person.stuck < STUCK_FOR_GOOD || (walkers.tick + person.number) % 60 !== 0 || !is_hidden(walkers, person.x, person.z)))
	if (walkers.fresh) {
		look_for_pavements(walkers)
	} else {
		// known since the start
	}
	const tries = walkers.fresh ? TRIES_AT_START : TRIES
	for (let number = 0; number < tries && walkers.people.length < walkers.wanted; number += 1) {
		try_one(walkers, walkers.fresh)
	}
	walkers.fresh = false
}

export function walkers_step(walkers, player, delta, most) {
	walkers.time += delta
	walkers.tick += 1
	walkers.wanted = Math.round(most * (FEWEST + (1 - FEWEST) * walkers.busy))
	if (walkers.drawn) {
		if (Math.hypot(player.place[0] - walkers.player.x, player.place[2] - walkers.player.z) > JUMP) {
			walkers.people = []
			walkers.fresh = true
		} else {
			// it drove on
		}
		const way = player.heading * RADIANS
		walkers.player = { x: player.place[0], y: player.place[1], z: player.place[2], way_x: Math.sin(way), way_z: -Math.cos(way), speed: player.speed }
		people_pavements(walkers)
		for (const person of walkers.people) {
			if ((walkers.tick + person.number * 5) % EVERY !== 0) {
				// he goes on as he did
			} else if (person.leader === undefined) {
				look_round(walkers, person)
			} else {
				look_for_leader(walkers, person)
			}
		}
		for (const person of walkers.people) {
			if (person.leader !== undefined) {
				keep_up(walkers, person)
			} else {
				// he looks round for himself
			}
			move(walkers, person, delta)
		}
	} else {
		// the city has no models of them
	}
	return walkers
}

export function walkers_drawn(walkers, there, all_kinds) {
	if (walkers.drawn !== there || walkers.all_kinds !== all_kinds) {
		walkers.drawn = there
		walkers.all_kinds = all_kinds
		walkers.people = []
		walkers.fresh = true
	} else {
		// as it was
	}
}

export function walkers_leave(walkers) {
	const gone = new Set(walkers.closed === undefined ? [] : walkers.people.filter((person) => walkers.closed(person.x, person.z)).map((person) => person.company))
	if (gone.size > 0) {
		walkers.people = walkers.people.filter((person) => !gone.has(person.company))
	} else {
		// nobody stands in it
	}
}

export function walkers_seen(walkers, since) {
	return walkers.people.map(function mover_of(person) {
		const far = person.speed * (since ?? 0)
		return {
			part: person.part, number: 30000 + person.number, place: [person.x + person.way_x * far, person.y, person.z + person.way_z * far], heading: person.way / RADIANS, nose: 0,
			colours: person.colours, lamps: NO_LAMPS, walk: { phase: (person.walked + far) / person.step_pair, shown: person.shown, size: person.size },
		}
	})
}
