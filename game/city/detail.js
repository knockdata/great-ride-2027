// game/city/detail.js — how finely a city is drawn on this device (1223-6). What a device cannot hold in its memory or cannot draw
// in time is taken away: its models are the plain ones, near by too (houses' windows, signs, cars, people, trees with fewer and
// larger leaves), the heavy ones are not even loaded; fewer things, smaller shadow maps, fewer pixels. A strong device loses nothing.
//
//   detail_of(phone, memory)     what a device begins with: LEAN on a phone or a tablet, whose browser says nothing of its memory and ends a page that
//                                takes much; a computer with so many gigabytes (undefined: it does not say) MIDDLE or FULL
//   detail_named(name)           "lean", "middle" or "full" (detail= tries one); undefined for any other word
//   lower_than(detail)           the next below it, undefined below LEAN
//   new_pace()                   how much of it this device keeps up with, found while it draws; pace.pixels: a share of detail.pixels
//   keep_pace(pace, drawn)       once a second, with how many pictures were drawn in it: "pixels" when pace.pixels changed, "lower" when it
//                                is time for lower_than(detail), "" when all stays
//
// Fewer pixels come first, as nobody misses them for a while: when they help the pictures come faster, and when they do not (a phone
// that saves its battery shows thirty a second whatever it draws) they are given back. A lower detail comes once the pictures are too
// few in spite of it.

// far_texels, near_texels: a side of the shadow map of a whole pack, and of the one round the eye
// fine: how far a model that has a plain form is drawn fine, a share of its own metres (city.js FINE_TIMES); 0: never, nor is it loaded
// trees: the same for the trees: near by none is ever plain
// windows, things, goods, plants: how far each is drawn, a share of city.js MAIN's metres: a window as a model, what stands on
//   the street and letters, what lies behind a shop's glass, trees and lamps
// medium, close: the same for the second and the third level of a pack's own faces (city_pack.js): windows' holes and reveals, bands, lane
//   lines; then thin mouldings, chamfers, the road's wear. close 0: the third is never drawn, and not even unpacked
// load, let_go: metres from the eye to a pack's nearest square within which it is read, and past which it is given back
// whole: metres past which a pack's houses give way to the far pack's plain ones (city.js look_afar); more than plants' reach
// pixels: the most a picture has; mirror: how many pictures one of the mirrors' lasts
// vehicles, people: a share of those a strong device has
// rich: how much of a pack's extra squares is read at all (a square says "rich": 1 or 2, a far pack's houses, then its woods,
// that only ordinary streets see; a square that says nothing is read by every level)
export const FULL = {
	name: "full", far_texels: 4096, near_texels: 2048, fine: 1, trees: 1, windows: 1, things: 1, goods: 1, plants: 1, medium: 1, close: 1,
	load: 500, let_go: 900, whole: Infinity, pixels: 3.4e6, mirror: 2, vehicles: 1, people: 1, rich: 2,
}
export const MIDDLE = {
	name: "middle", far_texels: 2048, near_texels: 2048, fine: 0.77, trees: 1, windows: 0.75, things: 0.8, goods: 1, plants: 0.75, medium: 0.7, close: 0.7,
	load: 400, let_go: 650, whole: 800, pixels: 2.4e6, mirror: 2, vehicles: 0.8, people: 0.8, rich: 1,
}
export const LEAN = {
	name: "lean", far_texels: 1024, near_texels: 1024, fine: 0, trees: 0.6, windows: 0.4, things: 0.55, goods: 0, plants: 0.5, medium: 0.35, close: 0,
	load: 260, let_go: 420, whole: 400, pixels: 1.3e6, mirror: 4, vehicles: 0.5, people: 0.5, rich: 0,
}
const DETAILS = [LEAN, MIDDLE, FULL]
// gigabytes; a browser says 8 at most
const FULL_FROM = 8

export function detail_of(phone, memory) {
	return phone ? LEAN : memory === undefined || memory >= FULL_FROM ? FULL : MIDDLE
}

export function detail_named(name) {
	return DETAILS.find((detail) => detail.name === name)
}

export function lower_than(detail) {
	return DETAILS[DETAILS.findIndex((one) => one.name === detail.name) - 1]
}

// pictures a second under which there are too many pixels, and over which there may be more again
const TOO_FEW = 50
const ENOUGH = 57
// fewer than this though fewer pixels do not help: a lower detail. Thirty is what a phone shows that saves its battery
const FAR_TOO_FEW = 27
// so few are drawn while something is read, or behind another window: they say nothing about the device
const RESTING = 8
const LEAST_PIXELS = 0.4
const STEP = 0.8
// the pictures a second that fewer pixels have to bring, or they are given back
const HELPS = 5
// seconds in a row before the pixels change, down and up (after going up in vain it waits longer), before a lower detail comes, and
// before fewer pixels that did not help are tried again (each time in vain three times longer)
const SOON = 2
const LATER = 20
const LOWER_AFTER = 5
const TRY_AGAIN = 60

export function new_pace() {
	return { pixels: 1, few: 0, enough: 0, waits: LATER, went_up: false, before: 0, in_vain: 0, tries_after: TRY_AGAIN, far_too_few: 0 }
}

export function keep_pace(pace, drawn) {
	const before = pace.pixels
	const says = drawn >= RESTING
	pace.in_vain = Math.max(0, pace.in_vain - 1)
	pace.few = says && drawn < TOO_FEW && pace.in_vain === 0 ? pace.few + 1 : 0
	pace.enough = drawn >= ENOUGH ? pace.enough + 1 : 0
	pace.far_too_few = says && drawn < (pace.pixels <= LEAST_PIXELS ? TOO_FEW : pace.in_vain > 0 ? FAR_TOO_FEW : 0) ? pace.far_too_few + 1 : 0
	if (pace.few >= SOON && pace.pixels > LEAST_PIXELS) {
		pace.before = pace.pixels === 1 ? drawn : pace.before
		pace.pixels = Math.max(LEAST_PIXELS, pace.pixels * STEP)
		pace.waits = pace.went_up ? pace.waits * 3 : pace.waits
		pace.went_up = false
		pace.few = 0
	} else if (pace.few >= SOON && drawn < pace.before + HELPS) {
		pace.pixels = 1
		pace.in_vain = pace.tries_after
		pace.tries_after *= 3
		pace.few = 0
	} else if (pace.enough >= pace.waits && pace.pixels < 1) {
		pace.pixels = Math.min(1, pace.pixels / STEP)
		pace.went_up = true
		pace.enough = 0
	} else {
		// as it was
	}
	const lower = pace.far_too_few >= LOWER_AFTER
	pace.far_too_few = lower ? 0 : pace.far_too_few
	return lower ? "lower" : pace.pixels !== before ? "pixels" : ""
}
