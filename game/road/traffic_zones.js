// game/road/traffic_zones.js — who goes first through a crossing (1223-6). Who drives into one gets a turn, a number, and holds his
// way until his tail has left it. Where two ways meet the one with the smaller number goes first; the other waits there for him, or
// drives behind him where the two ways begin or end together, as on one lane.
//
//   turn_for(traffic, vehicle, through, away)     the turn a vehicle would get for a way, away metres before its line; undefined:
//                                                 someone is in its way
//   take_hold(traffic, vehicle, through, turn), let_go(traffic, vehicle, through)     the way is the vehicle's, and is no longer
//   who_first(traffic, vehicle, through, away, other, his, front)     who of two goes first where their ways meet: IT, who asks,
//                                                 or THE_OTHER, front metres along his way (below 0: before its line); NEITHER:
//                                                 they would be there at one time
//   kept_by(traffic, vehicle, through)            what keeps a vehicle on a way it holds: { line: metres along it, where it waits for
//                                                 one who crosses first (999: for nobody), rear, speed: the tail of the one ahead on
//                                                 a way that begins or ends together with this one }. The player who drives through
//                                                 the crossing (traffic.player_on) goes first wherever nobody is before him
//   is_crossed(traffic, through, track)           whether someone on this way still has to come over that track (its number), and does
//                                                 not stand before it
//
// No two can wait for each other, nor three in a ring: everyone waits only for smaller numbers.

export const IT = 1
export const THE_OTHER = -1
export const NEITHER = 0
// ways nearer to each other than this, middle to middle, meet there, metres
const APART = 2.7
// how long it takes to get going from a stand, seconds
const STARTS = 0.8
// seconds between two who cross one after the other; and for who has waited so long
const BETWEEN = 1.5
const HURRIES = 0.7
const PATIENCE = 4
// who starts to drive while the one before him still crosses comes to the place so many seconds after him; that one has to drive at
// least so fast, metres a second
const AFTER = 0.5
const DRIVES = 1.5
// metres behind the place, and before it, that are kept free
const PASSED = 0.6
const LINE_BEFORE = 1.2
// one behind the other: metres and seconds between them, and how much the one behind may have to brake, metres a second squared
const SPACE = 2.5
const HEADWAY = 0.7
const EASES = 2.5
// who has stood before the rails for so many seconds, in fear of the tram, is passed by it
const LETS_TRAM = 4
// half the player's car, metres (drive.js has the same outline)
const PLAYER_HALF = 2.25

export function take_hold(traffic, vehicle, through, turn) {
	traffic.holding[through].push({ vehicle, turn })
	vehicle.holds.push(through)
}

export function let_go(traffic, vehicle, through) {
	traffic.holding[through] = traffic.holding[through].filter((one) => one.vehicle !== vehicle)
	vehicle.holds = vehicle.holds.filter((one) => one !== through)
}

// the metres along path one that lie too near to path two: { from, to }. Looked for once
function zone_of(traffic, one, two) {
	const { paths, zones } = traffic.ways
	const key = one * 65536 + two
	let zone = zones.get(key)
	if (zone === undefined) {
		const first = paths[one]
		const second = paths[two]
		zone = { from: first.long, to: 0 }
		for (let index = 0; index < first.x.length; index += 1) {
			for (let other = 0; other < second.x.length; other += 1) {
				if (Math.abs(first.x[index] - second.x[other]) < APART && Math.hypot(first.x[index] - second.x[other], first.z[index] - second.z[other]) < APART) {
					zone.from = Math.min(zone.from, index * first.step)
					zone.to = Math.max(zone.to, index * first.step)
				} else {
					// apart there
				}
			}
		}
		// they are said to meet and are nowhere that near: the whole way counts
		zone = zone.from > zone.to ? { from: 0, to: first.long } : zone
		zones.set(key, zone)
	} else {
		// known
	}
	return zone
}

// how far a vehicle's front is along a way it is on, comes to (below 0) or has left with its tail still there
function front_on(traffic, vehicle, through) {
	const { paths } = traffic.ways
	let front = vehicle.path === through ? vehicle.along : undefined
	let before = vehicle.along - paths[vehicle.path].long
	for (let index = 0; index < vehicle.route.length && front === undefined; index += 1) {
		front = vehicle.route[index] === through ? before : undefined
		before -= paths[vehicle.route[index]].long
	}
	let beyond = vehicle.along
	for (let index = 0; index < vehicle.trail.length && front === undefined; index += 1) {
		beyond += paths[vehicle.trail[index]].long
		front = vehicle.trail[index] === through ? beyond : undefined
	}
	return front ?? -999
}

function has_passed(traffic, vehicle, through, other) {
	return front_on(traffic, vehicle, through) - vehicle.long > zone_of(traffic, through, other).to + PASSED
}

// where one is on this way who is so many metres along the other, when both begin at one lane or end in one; undefined: they cross
function same_place(here, there, along) {
	return here.from === there.from ? along : here.to === there.to ? here.long - there.long + along : undefined
}

// whether one so many metres behind another can drive behind him without braking hard
function can_follow(behind, ahead, gap) {
	const faster = Math.max(0, behind.speed - ahead.speed)
	return gap > SPACE + behind.speed * HEADWAY + faster * faster / (2 * EASES)
}

// how many seconds a vehicle takes for so many metres when it pulls away to this speed
function seconds_for(vehicle, metres, fastest) {
	const { speed, eager } = vehicle
	const gaining = Math.max(0, fastest * fastest - speed * speed) / (2 * eager)
	return metres <= gaining ? (Math.sqrt(speed * speed + 2 * eager * Math.max(0, metres)) - speed) / eager : Math.max(0, fastest - speed) / eager + (metres - gaining) / fastest
}

export function who_first(traffic, vehicle, through, away, other, his, front) {
	const { paths } = traffic.ways
	const here = paths[through]
	const there = paths[other]
	const place = same_place(here, there, front)
	let first = NEITHER
	if (place !== undefined) {
		const behind_him = place - his.long + away
		const behind_it = -away - vehicle.long - place
		// out of one lane they drive one behind the other already
		const follows = (behind, ahead, gap) => here.from === there.from || can_follow(behind, ahead, gap)
		if (behind_him > behind_it) {
			first = follows(vehicle, his, behind_him) ? THE_OTHER : NEITHER
		} else {
			first = follows(his, vehicle, behind_it) ? IT : NEITHER
		}
	} else {
		const crossing = zone_of(traffic, through, other)
		const crossed = zone_of(traffic, other, through)
		const clears = (vehicle.speed < 2 ? STARTS : 0) + seconds_for(vehicle, away + crossing.to + vehicle.long, here.mean)
		const comes = seconds_for(his, crossed.from - front, Math.max(his.speed, there.mean))
		const reaches = seconds_for(vehicle, away + crossing.from - LINE_BEFORE, Math.max(vehicle.speed, here.mean))
		const gone = his.speed > DRIVES ? seconds_for(his, crossed.to + PASSED + his.long - front, there.mean) : 999
		if (comes > clears + (vehicle.waited > PATIENCE ? HURRIES : BETWEEN)) {
			first = IT
		} else {
			first = reaches > gone + AFTER ? THE_OTHER : NEITHER
		}
	}
	return first
}

export function turn_for(traffic, vehicle, through, away) {
	// it goes after the largest of the numbers that go first, and before the smallest of those it goes first of
	let after = -Infinity
	let before = Infinity
	for (const other of [through, ...traffic.ways.paths[through].meets]) {
		for (const { vehicle: his, turn } of traffic.holding[other]) {
			if (after < before && his !== vehicle && (other === through || !has_passed(traffic, his, other, through))) {
				const first = who_first(traffic, vehicle, through, away, other, his, front_on(traffic, his, other))
				after = first === THE_OTHER ? Math.max(after, turn) : first === NEITHER ? Infinity : after
				before = first === IT ? Math.min(before, turn) : before
			} else {
				// itself, or past the place where they meet
			}
		}
	}
	let turn = undefined
	if (after < before) {
		traffic.turns += 1
		turn = before === Infinity ? traffic.turns : after === -Infinity ? before - 1 : (after + before) / 2
	} else {
		// someone is in its way
	}
	return turn
}

export function kept_by(traffic, vehicle, through) {
	const { paths } = traffic.ways
	const own = traffic.holding[through].find((one) => one.vehicle === vehicle)
	const kept = { line: 999, rear: 999, speed: 0 }
	if (own !== undefined) {
		const front = front_on(traffic, vehicle, through)
		for (const other of paths[through].meets) {
			for (const { vehicle: his, turn } of traffic.holding[other]) {
				if (turn < own.turn && his !== vehicle && !has_passed(traffic, his, other, through)) {
					const place = same_place(paths[through], paths[other], front_on(traffic, his, other))
					const at = zone_of(traffic, through, other).from - LINE_BEFORE
					if (place !== undefined && place - his.long < kept.rear) {
						kept.rear = place - his.long
						kept.speed = his.speed
					} else if (place === undefined && front < at + LINE_BEFORE) {
						kept.line = Math.min(kept.line, at)
					} else {
						// a nearer one is known, or it is there already
					}
				} else {
					// it goes before that one, or he is through
				}
			}
		}
		keep_for_player(traffic, through, front, kept)
	} else {
		// nothing meets there
	}
	return kept
}

// the player drives through the crossing: the vehicle waits before his way, unless it is there already, or follows him
function keep_for_player(traffic, through, front, kept) {
	const { paths } = traffic.ways
	const { player_on } = traffic
	if (player_on !== undefined && paths[through].meets.includes(player_on.path)) {
		const tail = player_on.along - PLAYER_HALF
		const place = same_place(paths[through], paths[player_on.path], tail)
		const at = zone_of(traffic, through, player_on.path).from - LINE_BEFORE
		if (place !== undefined && place + PLAYER_HALF > front && place < kept.rear) {
			kept.rear = place
			kept.speed = Math.max(0, traffic.player.thing.speed)
		} else if (place === undefined && front < at + LINE_BEFORE && tail < zone_of(traffic, player_on.path, through).to + PASSED) {
			kept.line = Math.min(kept.line, at)
		} else {
			// it is before him, or he is past the place
		}
	} else {
		// he drives elsewhere
	}
}

export function is_crossed(traffic, through, track) {
	const stands_before = (vehicle) => vehicle.waited > LETS_TRAM && front_on(traffic, vehicle, through) < zone_of(traffic, through, track).from
	return traffic.holding[through].some(({ vehicle }) => !has_passed(traffic, vehicle, through, track) && !stands_before(vehicle))
}
