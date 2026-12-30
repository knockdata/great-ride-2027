// game/drive/map.jsx — the city's map: a tap on a start begins the drive there. On the way the map closes in on that place, and a card
// before it tells how much of what the drive needs is there.
//
//   <StartMap city={city} go={go} coming={coming} problem={problem} wheel_said={wheel_said} />
//          city: panel_map.jsx city_of; moved and zoomed by fingers, a trackpad or a wheel; go(place): a start's pin was tapped; coming: a
//          ref of { place, share (0 to 1) } from then on until one drives, else undefined; problem: a ref of what went wrong, or "";
//          wheel_said: a ref of what is told about a real steering wheel, "" without one
import "game/drive/map.css"
import { Show, ref, computed, watch } from "lib/ui/ui.js"
import { safe_area } from "lib/ui/app.js"
import { place_tapped } from "game/drive/panel_map.jsx"
import { fitted, draw_city } from "game/drive/map_draw.js"
import { translate } from "lib/language.js"

// the most points a metre the map zooms to, and how near it comes to a start on the way there
const CLOSE = 5
const ARRIVED = 2.2
// how long it takes to come so near, milliseconds
const FLIGHT = 1400
// a finger that moved less than this tapped
const TAP = 8
// the words over the map's lower edge with the space round them, points (map.css)
const HINT = 56

// kept while driving, so the map comes back as it was left
let kept_view = undefined

function softly(share) {
	return share * share * (3 - 2 * share)
}

export function StartMap({ city, go, coming, problem, wheel_said }) {
	const view = ref(kept_view)
	const size = ref({ width: 874, height: 402 })
	// the fingers on the map: pointerId → { x, y }
	const fingers = new Map()
	// where the one finger landed, while it may still be a tap; and where one was made
	let tap = undefined
	let tapped = undefined
	// the way to the start that was tapped: { from, to, begun }
	let flight = undefined

	function whole() {
		return fitted(city.shown, size.value.width, size.value.height, 0, HINT + safe_area().bottom)
	}
	function view_now() {
		return view.value ?? whole()
	}
	// a view kept within the city and between the whole of the drive and a street's width
	function look_at(next) {
		const { bounds } = city
		view.value = {
			x: Math.max(bounds.west, Math.min(bounds.east, next.x)),
			z: Math.max(bounds.north, Math.min(bounds.south, next.z)),
			scale: Math.max(whole().scale * 0.7, Math.min(CLOSE, next.scale)),
		}
		kept_view = view.value
	}
	// the map grown by share, the city under the screen's point staying under its new place
	function moved(from_x, from_y, to_x, to_y, share) {
		const before = view_now()
		const world_x = before.x + (from_x - size.value.width / 2) / before.scale
		const world_z = before.z + (from_y - size.value.height / 2) / before.scale
		look_at({ x: before.x, z: before.z, scale: before.scale * share })
		const { scale } = view.value
		look_at({ x: world_x - (to_x - size.value.width / 2) / scale, z: world_z - (to_y - size.value.height / 2) / scale, scale })
	}
	function down(event) {
		event.preventDefault()
		fingers.set(event.pointerId, { x: event.clientX, y: event.clientY })
		tap = fingers.size === 1 ? { x: event.clientX, y: event.clientY } : undefined
		tapped = undefined
	}
	// one finger moves the map, two zoom it
	function move(event) {
		const finger = fingers.get(event.pointerId)
		if (finger !== undefined && coming.value === undefined) {
			const now = { x: event.clientX, y: event.clientY }
			if (tap !== undefined && Math.hypot(now.x - tap.x, now.y - tap.y) > TAP) {
				tap = undefined
			} else {
				// still where it landed, or no tap any more
			}
			if (fingers.size === 1 && tap === undefined) {
				moved(finger.x, finger.y, now.x, now.y, 1)
			} else if (fingers.size === 2) {
				const [other] = [...fingers.entries()].filter(([each]) => each !== event.pointerId).map(([, place]) => place)
				const before = Math.max(20, Math.hypot(finger.x - other.x, finger.y - other.y))
				const after = Math.max(20, Math.hypot(now.x - other.x, now.y - other.y))
				moved((finger.x + other.x) / 2, (finger.y + other.y) / 2, (now.x + other.x) / 2, (now.y + other.y) / 2, after / before)
			} else {
				// a tap that may still be one, or a third finger
			}
			fingers.set(event.pointerId, now)
		} else {
			// no finger down, or on the way to a start
		}
	}
	function release(event, cancelled) {
		fingers.delete(event.pointerId)
		tapped = cancelled ? undefined : tap
		tap = undefined
	}
	// after the finger is up: only a click lets a page ask for the phone's motion and the whole screen
	function click() {
		if (tapped !== undefined && coming.value === undefined) {
			const { scale, x, z } = view_now()
			const place = place_tapped(city, x + (tapped.x - size.value.width / 2) / scale, z + (tapped.y - size.value.height / 2) / scale, scale)
			if (place !== undefined) {
				go(place)
			} else {
				// no start there
			}
		} else {
			// the map was moved, or one is on the way
		}
		tapped = undefined
	}
	function wheel(event) {
		event.preventDefault()
		if (coming.value === undefined) {
			moved(event.clientX, event.clientY, event.clientX, event.clientY, Math.exp(-event.deltaY / 300))
		} else {
			// on the way to a start
		}
	}
	function fly(wanted) {
		if (wanted !== undefined && flight === undefined) {
			const { x, z } = wanted.place
			flight = { from: view_now(), to: { x, z, scale: ARRIVED }, begun: performance.now() }
		} else if (wanted === undefined) {
			flight = undefined
		} else {
			// on its way
		}
	}
	// where the map looks on the way: it comes nearer by the same share in the same time, the start drifting into the middle
	function flown() {
		const share = softly(Math.min(1, (performance.now() - flight.begun) / FLIGHT))
		const { from, to } = flight
		const scale = from.scale * (to.scale / from.scale) ** share
		const left = (1 - share) * from.scale / scale
		return { x: to.x + (from.x - to.x) * left, z: to.z + (from.z - to.z) * left, scale }
	}
	function draw(canvas) {
		const box = { x: 0, y: 0, width: size.value.width, height: size.value.height }
		if (coming.value !== undefined && flight !== undefined) {
			draw_city(canvas, box, city, flown())
			if (performance.now() - flight.begun < FLIGHT) {
				canvas.again()
			} else {
				// there
			}
		} else {
			draw_city(canvas, box, city, view_now())
		}
	}
	watch(coming, fly)
	const canvas = <canvas class="map_canvas" name="map_canvas" width={() => size.value.width} height={() => size.value.height} draw={draw} onpointerdown={down} onclick={click} onwheel={wheel} />
	// the canvas's points are its box's
	canvas.on_resize(function resized({ width, height }) {
		if (width !== size.value.width || height !== size.value.height) {
			size.value = { width, height }
		} else {
			// the size it was
		}
	})
	return (
		<div class="map" name="start_map" onpointermove={move} onpointerup={(event) => release(event, false)} onpointercancel={(event) => release(event, true)}>
			{canvas}
			<Show when={computed(() => coming.value === undefined)}>
				{() => <div class="map_foot">
					<Show when={computed(() => wheel_said.value !== "")}>
						{() => <div class="map_wheel" name="map_wheel">{() => wheel_said.value}</div>}
					</Show>
					<div class="map_hint" name="map_hint">{() => problem.value === "" ? translate("Tap a Start") : problem.value}</div>
				</div>}
			</Show>
			<Show when={computed(() => coming.value !== undefined)}>
				{() => <div class="map_coming" name="map_coming">
					<div class="map_coming_place">{() => coming.value?.place.name ?? ""}</div>
					<div class="map_coming_way"><div class="map_coming_there" name="map_coming_there" style={{ width: () => `${Math.round((coming.value?.share ?? 0) * 100)}%` }} /></div>
					<div class="map_coming_share">{() => `${Math.round((coming.value?.share ?? 0) * 100)} %`}</div>
				</div>}
			</Show>
		</div>
	)
}
