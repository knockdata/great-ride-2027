// game/drive/map_draw.js — the map of the drive on a canvas. map: panel_map.jsx city_of; view: { x, z (the city's place in the middle), scale
// (points a metre) }.
//
//   fitted(shown, width, height, top, bottom)    the view that shows a box of the city, clear of what lies over its top and its bottom
//   draw_city(canvas, box, map, view)            the city, its names, and the places as pins
import { loop_pieces } from "game/drive/panel_map.jsx"
import { width_of } from "game/drive/words.js"

const LAND = "#171c22"
const WATER = "#0e2638"
const GREEN_LAND = "#16291f"
const HOUSE = "#252d36"
const CASING = "#0c0f13"
const SURFACE = "#4b5663"
const WALK = "#2e3741"
const LOOP = "#ffb24a"
const NAME = "#b9c3cc"
const PIN_NAME = "#f1f4f6"

// the view that shows a box of the city on a canvas of this size, clear of what lies over its top and its bottom
export function fitted(shown, width, height, top, bottom) {
	const scale = Math.min(width * 0.82 / Math.max(shown.east - shown.west, 100), (height - top - bottom) * 0.92 / Math.max(shown.south - shown.north, 100))
	return { x: (shown.west + shown.east) / 2, z: (shown.north + shown.south) / 2 + (bottom - top) / 2 / scale, scale }
}

// whether a name's circles lie on none already written
function free(taken, circles) {
	return circles.every((circle) => taken.every((other) => Math.hypot(circle.x - other.x, circle.y - other.y) > circle.radius + other.radius))
}

// the circles along a text of so many points, from its middle at x, y turned by angle
function circles_along(x, y, angle, long, radius) {
	const circles = []
	const count = Math.max(1, Math.ceil(long / (radius * 1.5)))
	for (let index = 0; index < count; index += 1) {
		const along = (index + 0.5) / count * long - long / 2
		circles.push({ x: x + Math.cos(angle) * along, y: y + Math.sin(angle) * along, radius })
	}
	return circles
}

// the street's names along the streets, the longest roads first, none over another
function draw_names(canvas, box, map, view, taken) {
	const size = 11
	for (const entry of map.names) {
		const long = width_of(entry.name) * size
		const written = []
		for (const stretch of entry.stretches) {
			if (written.length < 2 && stretch.length * view.scale >= long * 0.85) {
				const x = box.x + box.width / 2 + (stretch.x - view.x) * view.scale
				const y = box.y + box.height / 2 + (stretch.z - view.z) * view.scale
				const circles = circles_along(x, y, stretch.angle, long, size * 0.6)
				const seen = x > box.x && x < box.x + box.width && y > box.y && y < box.y + box.height
				if (seen && free(taken, circles) && written.every((other) => Math.hypot(other.x - x, other.y - y) > 420)) {
					canvas.text(entry.name, x, y, { color: NAME, size, weight: 500, align: "center", baseline: "middle", rotation: stretch.angle })
					taken.push(...circles)
					written.push({ x, y })
				} else {
					// no room for it here
				}
			} else {
				// too short at this zoom, or written already
			}
		}
	}
}

// the places as pins, with their names beside them where there is room
function draw_places(canvas, box, map, view, taken) {
	const size = 12
	const pins = map.places.map((place) => ({ name: place.name, x: box.x + box.width / 2 + (place.x - view.x) * view.scale, y: box.y + box.height / 2 + (place.z - view.z) * view.scale }))
	// every pin first, so no name is written where another pin stands
	for (const { x, y } of pins) {
		canvas.circle(x, y, 7, { fill: LAND, stroke: LOOP, line_width: 2.5 })
		canvas.circle(x, y, 2.5, { fill: LOOP })
		taken.push({ x, y, radius: 9 })
	}
	for (const { name, x, y } of pins) {
		const long = width_of(name) * size + 12
		const sides = [x + 14 + long / 2, x - 14 - long / 2]
		const middle = sides.find((each) => free(taken, circles_along(each, y, 0, long, 9)))
		if (middle !== undefined) {
			canvas.rect(middle - long / 2, y - 10, long, 20, { fill: "rgba(10, 13, 17, 0.82)", radius: 4 })
			canvas.text(name, middle, y, { color: PIN_NAME, size, weight: 600, align: "center", baseline: "middle" })
			taken.push(...circles_along(middle, y, 0, long, 9))
		} else {
			// its pin alone at this zoom
		}
	}
}

// the city itself, the ground in metres under the camera
function draw_ground(canvas, box, map, view) {
	const { scale } = view
	canvas.rect(box.x, box.y, box.width, box.height, { fill: LAND })
	canvas.camera({ x: view.x - (box.x + box.width / 2) / scale, y: view.z - (box.y + box.height / 2) / scale, zoom: scale })
	canvas.triangles(map.green, { fill: GREEN_LAND })
	canvas.triangles(map.water, { fill: WATER })
	canvas.lines(map.shores, { stroke: WATER, cap: "round" })
	if (scale > 0.25) {
		canvas.triangles(map.houses, { fill: HOUSE })
	} else {
		// too small to tell apart
	}
	canvas.lines(map.walks, { stroke: WALK, cap: "round" })
	canvas.lines(map.casings, { stroke: CASING, cap: "round" })
	canvas.lines(map.surfaces, { stroke: SURFACE, cap: "round" })
	canvas.lines(loop_pieces(map, scale, 2.5), { stroke: LOOP, cap: "round", opacity: 0.85 })
	canvas.camera()
}

// the city, then what keeps its size on the screen
export function draw_city(canvas, box, map, view) {
	draw_ground(canvas, box, map, view)
	const taken = []
	draw_places(canvas, box, map, view, taken)
	draw_names(canvas, box, map, view, taken)
}
