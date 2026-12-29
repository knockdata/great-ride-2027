// game/controls/hands.js — what two hands on a phone say, made into what a driver does (1223-6): the phone tilted like a
// steering wheel turns it, tipped up or down moves the eyes, a sudden turn of the whole phone turns the head and never the
// wheel. Where the phone itself shows the road (alone: no TV) the eyes stay on it, so the sudden turn is a sharp turn of the
// car instead: the wheel goes hard to that side until the phone comes back or the car stands along the street it turns into (a
// quarter round where there is none). The eyes look where the car goes, never where the wheel is turned: that makes one dizzy.
//
//   hands_start()                              the filter's state before anything was felt: call it again when driving begins,
//                                              so the phone's pitch at that moment becomes the middle
//   hands_step(filter, raw, delta, numbers)    { filter, driver }
// raw, a frame: { weight (how many times heavier than a phone what is held is), roll, pitch, yaw (degrees: the phone as it is held lying), yaw_rate, roll_rate, pitch_rate (degrees a
// second, + to the right), gas, brake (how hard each pedal is pressed, 0 to 1), signal (the stalk: -1 left, 0 off, 1 right),
// start (the engine's button pressed in this frame), gear ("P", "R" or "D"),
// aided (how much the car may steer by itself, 0 to 1), alone (the phone shows the road itself), drives (the engine runs, D is in and the car does not roll backwards: only then is
// there a sharp turn), heading (the car's, degrees), coming (the heading it will have once its wheel is let go and straight),
// street (the heading of the street it is on, the lane that goes its way; undefined where there is none) }
// driver: { wheel (-1 full left to 1 full right), gas, brake, look (-1 the head turned left to 1 right), look_up (-1 to 1),
// signal, start, gear, aided, alone }
//
// The sudden turn is read from yaw_rate (a keyboard makes it too: 120 degrees a second for 0.2 s, and the same back), but only
// where the phone turns far more than it tilts (TURNS_OVER_TILT): hands that steer turn a phone that lies rather flat about the
// upright as well, half as much as they tilt it when one end is let down, up to twice as much when it is turned like a wheel.
// Tipping the upper edge away from the player looks down, as through a window.

// how long the roll is remembered, and how far before a sudden turn its value is taken from
const REMEMBERED = 0.4
const BEFORE_TURN = 0.1
// a sudden turn goes round so many times further than the phone tilts to a side meanwhile
const TURNS_OVER_TILT = 2.5
// the first second learns how the phone is held; and while the car stands in P the middle goes along with it so soon (seconds): it is held
// up to look at it, laid down, tapped, and was still held high for half a minute when one drove off (2026-12-24)
const LEARNING = 1
const STANDING_FOLLOW = 1.5
// a sharp turn goes into a street that leads this far round from where it began, no less and no more (degrees)
const SHARP_LEAST = 35
const SHARP_MOST = 135
// how long the direction the phone was turned from is kept: coming back within it is no turn to the other side (seconds)
const KEPT = 12
// a sudden turn this long after the last one is a new one, not the same going on (seconds)
const NEW_TURN = 0.5
// hands turn a phone about a quarter round: further it is the player who turns round, and the car keeps its way (degrees)
const HANDS_TURN = 110
// the phone tilted so far to the other side takes the wheel back from a sharp turn (degrees)
const TAKES_BACK = 12

export function hands_start() {
	return {
		time: 0, rolls: [], turns: [], away: 0, look: 0, looked_at: -KEPT, turned_at: -KEPT, sudden_at: -KEPT, holding: false, held_roll: 0, turns_round: false, wheel: 0, rest_pitch: 0, learned: 0, look_up: 0,
		// the sharp turn: its side (0: none), and the car's heading when the phone was turned (undefined: not turned)
		sharp: 0, sharp_from: undefined,
	}
}

// the roll as it was a moment ago
function roll_before(rolls, time) {
	let found = rolls.length > 0 ? rolls[0].roll : 0
	for (const one of rolls) {
		if (one.time <= time) {
			found = one.roll
		}
	}
	return found
}

// the whole phone's turning: starts and ends a look, and says whether the wheel is to be held: only while the phone turns so, and
// a moment after (a wheel that waited for calm hands stood half over for twenty seconds, 2026-12-23)
function follow_turn(filter, raw, delta, numbers) {
	// where the phone rests follows it slowly, but not while it is held turned
	const kept = Math.abs(filter.away) > numbers.look_degrees * 0.4 && filter.time - filter.looked_at < KEPT
	filter.away = (filter.away + raw.yaw_rate * delta) * (kept ? 1 : Math.exp(-delta / numbers.rest_follow))
	filter.turns = filter.turns.filter((one) => one.time > filter.time - numbers.look_within)
	filter.turns.push({ time: filter.time, turned: raw.yaw_rate * delta, tilted: raw.roll_rate * delta })
	const sudden = Math.abs(raw.yaw_rate) >= Math.max(numbers.turn_rate, TURNS_OVER_TILT * Math.abs(raw.roll_rate))
	if (sudden && !filter.holding) {
		filter.held_roll = roll_before(filter.rolls, filter.time - BEFORE_TURN)
	}
	filter.sudden_at = sudden ? filter.time : filter.sudden_at
	filter.holding = filter.time - filter.sudden_at < numbers.calm_seconds
	const turned = filter.turns.reduce((sum, one) => sum + one.turned, 0)
	const tilted = filter.turns.reduce((sum, one) => sum + one.tilted, 0)
	if (Math.abs(turned) >= Math.max(numbers.look_degrees, TURNS_OVER_TILT * Math.abs(tilted))) {
		const side = Math.sign(turned)
		const anew = filter.time - filter.turned_at > NEW_TURN
		filter.turned_at = filter.time
		// it comes back to where this turn began, however far the rest had followed
		if (anew && !kept) {
			filter.away = turned
		}
		// a turn that ends away from the rest direction is a look, one that ends near it is the phone coming back: a little past
		// the middle too, as hands do
		if (Math.sign(filter.away) === side && Math.abs(filter.away) > numbers.look_degrees * (anew ? 0.6 : 1.2)) {
			filter.look = side
			filter.looked_at = filter.time
		} else {
			filter.look = 0
		}
		filter.turns = []
	}
	// a player who turns round, with the phone: where they look then is ahead
	filter.turns_round = Math.abs(filter.away) > HANDS_TURN || filter.turns_round && filter.time - filter.sudden_at < NEW_TURN
	if (filter.turns_round) {
		filter.away = 0
		filter.look = 0
	} else {
		// only the hands turned
	}
	const back = filter.away * filter.look < numbers.look_degrees * 0.4
	if (filter.look !== 0 && (back || filter.time - filter.looked_at > (raw.alone ? numbers.sharp_seconds : numbers.look_seconds))) {
		filter.look = 0
	}
}

// the shorter way round from one heading to another, degrees
function between(from, to) {
	return ((to - from) % 360 + 540) % 360 - 180
}

// the phone turned suddenly where it shows the road itself: a sharp turn begins, and ends once for that turn of the phone. A car
// that does not drive forwards forgets the turn, so it does not begin later when D is put in
function follow_sharp(filter, raw, numbers) {
	if (raw.drives === false) {
		filter.look = 0
	} else {
		// a turn of the phone counts
	}
	if (filter.look === 0) {
		filter.sharp = 0
		filter.sharp_from = undefined
	} else if (filter.sharp_from === undefined) {
		filter.sharp = filter.look
		filter.sharp_from = raw.heading
	} else {
		const street = raw.street === undefined ? 0 : between(filter.sharp_from, raw.street) * filter.look
		const wanted = street >= SHARP_LEAST && street <= SHARP_MOST ? street : numbers.sharp_degrees
		if (between(filter.sharp_from, raw.coming) * filter.look >= wanted - 1 || raw.roll * filter.look < -TAKES_BACK) {
			filter.sharp = 0
		}
	}
}

// the roll made into the wheel: nothing near the middle, fine there, coarser towards the ends. A tablet is wide and heavy: hands that tilt a
// phone by twenty degrees tilt it by ten (2026-12-24), so its wheel is full over sooner
function wheel_of(roll, weight, numbers) {
	const full = weight > 1 ? numbers.tablet_full : numbers.wheel_full
	const over = Math.max(0, Math.abs(roll) - numbers.wheel_dead) / Math.max(1, full - numbers.wheel_dead)
	return Math.sign(roll) * Math.pow(Math.min(1, over), numbers.wheel_curve)
}

// the pitch against the middle it was held at
function follow_pitch(filter, raw, delta, numbers) {
	if (filter.learned < LEARNING) {
		filter.learned += delta
		filter.rest_pitch += (raw.pitch - filter.rest_pitch) * Math.min(1, delta / filter.learned)
	} else if (!filter.holding) {
		filter.rest_pitch += (raw.pitch - filter.rest_pitch) * (1 - Math.exp(-delta / (raw.drives === false ? STANDING_FOLLOW : numbers.pitch_follow)))
		const off = raw.pitch - filter.rest_pitch
		const over = Math.max(0, Math.abs(off) - numbers.pitch_dead) / Math.max(1, numbers.pitch_full - numbers.pitch_dead)
		filter.look_up = -Math.sign(off) * Math.min(1, over)
	}
}

export function hands_step(filter, raw, delta, numbers) {
	const next = { ...filter, time: filter.time + delta, rolls: filter.rolls.filter((one) => one.time > filter.time - REMEMBERED) }
	follow_turn(next, raw, delta, numbers)
	if (!next.holding) {
		next.rolls.push({ time: next.time, roll: raw.roll })
	}
	if (raw.alone) {
		follow_sharp(next, raw, numbers)
	} else {
		// the TV has the road again: no sharp turn is left over
		next.sharp = 0
		next.sharp_from = undefined
	}
	const wanted = next.sharp !== 0 ? next.sharp : wheel_of(next.holding ? next.held_roll : raw.roll, raw.weight, numbers)
	next.wheel += (wanted - next.wheel) * (1 - Math.exp(-delta / Math.max(0.001, numbers.wheel_smooth)))
	follow_pitch(next, raw, delta, numbers)
	const look = raw.alone ? 0 : next.look
	const driver = { wheel: next.wheel, gas: raw.gas, brake: raw.brake, look, look_up: next.look_up, signal: raw.signal, start: raw.start, gear: raw.gear, aided: raw.aided, alone: raw.alone }
	return { filter: next, driver }
}
