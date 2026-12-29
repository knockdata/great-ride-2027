// game/road/guide.js — the way told as an examiner tells it (1223-8): along the city's drive (the loop and the turns of its map.json),
// and back to it for who has left it; a city with several drives: the chosen one, or else one the start stands on. No drawing (guide_sign.js), no voice (app.jsx).
//
//   guide_start(city, start)         the guide of one drive; undefined where the city's drive has no turns, or where start
//                                    ({ x, z, heading }) does not stand on it and look along it
//   guide_step(guide, car, ways)     what is ahead of the car (drive.js), after each step: { metres, do, street, say, then, again,
//                                    sentences }, or undefined where nothing is to be told; ways: traffic_ways.js's, for the way back
//                                    do: "left", "right", "straight", "roundabout 2" (which exit), "leave", "merge", "loop" or
//                                    "arrived"; say: the sentence in English, "{street}" where the street's name goes; then: the do of
//                                    the turn right after it, undefined where none is that close; again: another number each time
//                                    sentences ([{ say, street, then }], then: it goes on from one told before) are to be spoken
//   guide_line(guide, metres)        the way that is told, from the car on, so far: lines of places, [[x, z], …] each
//
// A turn is told once, some seconds before it, together with one that follows right after it, and is shown from the one before it on.
// Who leaves the drive hears no reproach: the shortest lawful way over the lanes leads him back to where the drive goes on, turn by
// turn like before.

// the car is on the drive this near to its line (metres), looking along it within this angle (degrees)
const NEAR = 14
const ALONG = 75
// a start further from the line than this is a free drive, metres
const START_NEAR = 20
// the drive is looked for this far behind and before where the car was last on it, metres: a street it goes along twice is told apart
const BEHIND = 40
const BEFORE = 220
// off the drive for so long, seconds, before a way back is looked for; how often it is looked for again, and how near to it (metres)
// the car follows the one it was told
const LEFT_FOR = 1.5
const BACK_EVERY = 1
const KEEPS = 6
// the car's place on the drive is looked for this often, seconds
const LOOKS_EVERY = 0.1
// a turn is spoken so many seconds before it at the street's limit, but no later than so many metres before it
const TOLD_BEFORE = 11
const TOLD_LEAST = 90
// a turn is behind the car once it is this far past it, metres
const PASSED = 6
// a turn no more than so many metres after another one is told with it: there is no time for a sentence between the two
const CLOSE = 90
// the drive's end is told so many metres before it, and it is over this near to it
const END_BEFORE = 120
const END_NEAR = 12
// the way back may be this long at most, metres, and joins the drive no further on than this
const BACK_LONGEST = 4000
const JOINS_WITHIN = 2500
// a way through a crossing that turns by more than this (degrees) goes back where it came from: never told
const TURNED_BACK = 150
// traffic_ways.js's kinds: a lane, and a way through a crossing
const LANE = 0
const THROUGH = 1

const RADIANS = Math.PI / 180

// the angle between two headings, 0 to 180
function between(one, two) {
	const away = Math.abs(one - two) % 360
	return away > 180 ? 360 - away : away
}

// the way from one point to another, degrees clockwise from north
function heading_of(from_x, from_z, to_x, to_z) {
	return Math.atan2(to_x - from_x, from_z - to_z) / RADIANS
}

// the drive's line as pieces: { x, z, to_x, to_z, heading, long, at (metres from the start) }
function pieces_of(line) {
	const pieces = []
	let at = 0
	for (let index = 1; index < line.length; index += 1) {
		const [x, z] = line[index - 1]
		const [to_x, to_z] = line[index]
		const long = Math.hypot(to_x - x, to_z - z)
		if (long > 0.01) {
			pieces.push({ x, z, to_x, to_z, heading: heading_of(x, z, to_x, to_z), long, at })
			at += long
		} else {
			// the same point twice
		}
	}
	return pieces
}

// the place of the drive nearest to x, z that goes the way of heading, between two places of it: { at, away }, or undefined where
// none is within reach. Of two as near, the one that comes first
function place_on(pieces, x, z, heading, from, to, reach) {
	let found = undefined
	for (const piece of pieces) {
		if (piece.at + piece.long >= from && piece.at <= to && between(piece.heading, heading) < ALONG) {
			const share = Math.max(0, Math.min(1, ((x - piece.x) * (piece.to_x - piece.x) + (z - piece.z) * (piece.to_z - piece.z)) / (piece.long * piece.long)))
			const away = Math.hypot(piece.x + (piece.to_x - piece.x) * share - x, piece.z + (piece.to_z - piece.z) * share - z)
			if (away < reach && (found === undefined || away < found.away - 1)) {
				found = { at: piece.at + piece.long * share, away }
			} else {
				// further off
			}
		} else {
			// another part of the drive, or the other way along it
		}
	}
	return found
}

// a round trip as it is driven from one place of it: once round and back to that place
function round_from(pieces, turns, metres, at) {
	const first = pieces.findIndex((piece) => piece.at + piece.long >= at)
	const begun = pieces[first].at
	const from_there = (place) => (place - begun + metres) % metres
	return {
		pieces: [...pieces.slice(first), ...pieces.slice(0, first)].map((piece) => ({ ...piece, at: from_there(piece.at) })),
		turns: turns.map((turn) => ({ ...turn, at: from_there(turn.at) })).sort((one, two) => one.at - two.at),
		at: at - begun,
	}
}

// the guide of one drive, or undefined
function guide_of(city, start) {
	const pieces = pieces_of(city.loop ?? [])
	const turns = city.turns ?? []
	const place = turns.length === 0 ? undefined : place_on(pieces, start.x, start.z, start.heading, 0, Infinity, START_NEAR)
	let guide = undefined
	if (place !== undefined) {
		const first = pieces[0]
		const last = pieces[pieces.length - 1]
		const metres = last.at + last.long
		// its end runs on into its beginning; a test drive's comes back to the office the other way
		const round = Math.hypot(last.to_x - first.x, last.to_z - first.z) < START_NEAR && between(last.heading, first.heading) < ALONG
		const drive = round ? round_from(pieces, turns, metres, place.at) : { pieces, turns, at: place.at }
		guide = { ...drive, metres, looked: -9, seen_at: 0, spoken: [], again: 0, back: undefined, back_at: -9, over: false, told: undefined, sentences: [] }
	} else {
		// a drive of one's own
	}
	return guide
}

export function guide_start(city, start) {
	return [city, ...(city.drives ?? [])].reduce((found, drive) => found ?? guide_of(drive, start), undefined)
}

// the lane or the way through a crossing, of these, the car is on: { path, along }, or undefined where none is within reach (metres)
function under_of(paths, car, reach) {
	const [x, y, z] = car.place
	let found = undefined
	for (const path of paths) {
		if ((path.kind === LANE || path.kind === THROUGH) && x > path.low[0] - reach && x < path.high[0] + reach && z > path.low[1] - reach && z < path.high[1] + reach) {
			for (let index = 0; index < path.x.length; index += 1) {
				const before = Math.max(0, index - 1)
				const after = Math.min(path.x.length - 1, index + 1)
				const away = Math.hypot(path.x[index] - x, path.z[index] - z) + (path.y === undefined ? 0 : Math.abs(path.y[index] - y))
				if (away < (found?.away ?? reach) && between(heading_of(path.x[before], path.z[before], path.x[after], path.z[after]), car.heading) < ALONG) {
					found = { path, along: index * path.step, away }
				} else {
					// further off, or the other way
				}
			}
		} else {
			// nowhere near
		}
	}
	return found
}

// the way a path begins and the way it ends, degrees
function first_heading(path) {
	return heading_of(path.x[0], path.z[0], path.x[1], path.z[1])
}

function last_heading(path) {
	const last = path.x.length - 1
	return heading_of(path.x[last - 1], path.z[last - 1], path.x[last], path.z[last])
}

function turns_back(path) {
	return path.kind === THROUGH && between(first_heading(path), last_heading(path)) > TURNED_BACK
}

// the shortest way from the car to where the drive goes on: { paths (from the car's own on), joins (the place of the drive) }, or undefined
function way_back(guide, car, ways) {
	const under = under_of(ways.paths, car, NEAR)
	let result = undefined
	if (under !== undefined) {
		const reached = new Map()
		const open = [{ path: under.path, metres: under.path.long - under.along, from: undefined }]
		reached.set(under.path.number, open[0])
		while (open.length > 0 && result === undefined) {
			let nearest = 0
			for (let index = 1; index < open.length; index += 1) {
				nearest = open[index].metres < open[nearest].metres ? index : nearest
			}
			const [step] = open.splice(nearest, 1)
			const joined = step.from === undefined || step.path.kind !== LANE ? undefined : place_on(guide.pieces, step.path.x[0], step.path.z[0], first_heading(step.path), guide.at - BEHIND, guide.at + JOINS_WITHIN, NEAR)
			if (joined !== undefined) {
				const paths = []
				for (let one = step; one !== undefined; one = one.from) {
					paths.unshift(one.path)
				}
				result = { paths, joins: joined.at, first: under.path.number }
			} else if (step.metres < BACK_LONGEST) {
				for (const number of step.path.next) {
					const path = ways.paths[number]
					if (reached.has(number) === false && turns_back(path) === false) {
						const next = { path, metres: step.metres + path.long, from: step }
						reached.set(number, next)
						open.push(next)
					} else {
						// come to already, or it turns round
					}
				}
			} else {
				// too far
			}
		}
	} else {
		// on no street
	}
	return result
}

// whether the car still follows the way back it was told
function keeps_to(back, car) {
	return back !== undefined && under_of(back.paths, car, KEEPS) !== undefined
}

// the turns of the way back that are told now, from where the car is, the next one first: [{ metres, do, street, say, key }]; none: straight
// on to the drive
function turns_of_way(back, car, ways) {
	const under = under_of(back.paths, car, NEAR)
	const from = under === undefined ? -1 : back.paths.findIndex((path) => path.number === under.path.number)
	let metres = from < 0 ? 0 : -under.along
	const found = []
	for (let index = Math.max(0, from); index < back.paths.length && found.length < 2; index += 1) {
		const path = back.paths[index]
		if (path.kind === THROUGH && path.turn !== 0 && metres > -PASSED) {
			const street = ways.paths[path.to].street
			const side = path.turn < 0 ? "left" : "right"
			const named = street !== "" && street !== "-"
			found.push({ metres: Math.max(0, metres), do: side, street: named ? street : "", say: named ? `Turn ${side} into {street}` : `Turn ${side}`, key: `back ${path.number}` })
		} else {
			// it goes on as it is
		}
		metres += path.long
	}
	return found.length > 0 ? told_together(found) : [{ metres: Math.max(0, metres), do: "straight", street: "", say: "Go straight on", key: `back to ${Math.round(back.joins)}` }]
}

// of the next two turns, those that are told in one go
function told_together([next, after]) {
	return after !== undefined && after.metres - next.metres < CLOSE ? [next, after] : [next]
}

// the drive's turns that are told now, the next one first, or its end
function turns_ahead(guide) {
	const first = guide.turns.findIndex((one) => one.at > guide.at - PASSED)
	return first < 0
		? [{ metres: Math.max(0, guide.metres - guide.at), do: "arrived", street: "", say: "That was the whole drive: stop where there is room", key: "end" }]
		: told_together(guide.turns.slice(first, first + 2).map((turn) => ({ metres: Math.max(0, turn.at - guide.at), do: turn.do, street: turn.street, say: turn.say, key: `turn ${turn.at}` })))
}

// how many metres before a turn it is spoken
function told_before(turn, car) {
	return turn.do === "arrived" ? END_BEFORE : Math.max(TOLD_LEAST, car.limit / 3.6 * TOLD_BEFORE)
}

// where on the drive the car is now; back: the way to it once the car has been off it for a while
function look(guide, car, ways) {
	const [x, , z] = car.place
	const near = place_on(guide.pieces, x, z, car.heading, guide.at - BEHIND, guide.at + BEFORE, NEAR)
	const place = near ?? (guide.back === undefined ? undefined : place_on(guide.pieces, x, z, car.heading, guide.at - BEHIND, guide.at + JOINS_WITHIN, NEAR))
	if (place !== undefined) {
		guide.at = place.at
		guide.seen_at = car.time
		guide.back = undefined
		guide.over = guide.over || guide.metres - guide.at < END_NEAR
	} else if (car.time - guide.seen_at > LEFT_FOR && car.time - guide.back_at > BACK_EVERY && ways !== undefined && keeps_to(guide.back, car) === false) {
		guide.back_at = car.time
		guide.back = way_back(guide, car, ways)
	} else {
		// on the drive a moment ago, or on the way back to it
	}
}

export function guide_step(guide, car, ways) {
	if (guide.over === false && car.time - guide.looked >= LOOKS_EVERY) {
		guide.looked = car.time
		look(guide, car, ways)
		const turns = guide.back === undefined ? turns_ahead(guide) : turns_of_way(guide.back, car, ways)
		const [turn, after] = turns
		const news = turns.filter((one) => guide.spoken.includes(one.key) === false)
		if (news.length > 0 && turn.metres < told_before(turn, car)) {
			guide.spoken = turns.map((one) => one.key)
			guide.sentences = news.map((one) => ({ say: one.say, street: one.street, then: one !== turn }))
			guide.again += 1
		} else {
			// told before, or still far away
		}
		guide.told = guide.over ? undefined : { metres: turn.metres, do: turn.do, street: turn.street, say: turn.say, then: after?.do, again: guide.again, sentences: guide.sentences }
	} else {
		// as it was a moment ago
	}
	return guide.told
}

export function guide_line(guide, metres) {
	const drive = []
	const from = guide.back === undefined ? guide.at : guide.back.joins
	for (const piece of guide.pieces) {
		if (piece.at + piece.long > from && piece.at < from + metres) {
			drive.push(...(drive.length === 0 ? [[piece.x, piece.z]] : []), [piece.to_x, piece.to_z])
		} else {
			// behind the car, or too far ahead
		}
	}
	const back = guide.back === undefined ? [] : guide.back.paths.map((path) => Array.from(path.x).map((x, index) => [x, path.z[index]]))
	return [drive, ...back]
}
