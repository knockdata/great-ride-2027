// game/drive/views.js — from where the road is seen (1223-6): from the driver's seat (scene.js), or by a camera outside, as a film
// does: on the bonnet, behind the car, high above it.
//
//   VIEWS                                            their names, as the button goes through them: "driver", "hood", "behind", "above"
//   view_after(name)                                 the next one
//   follow_view(camera, name, car, delta, shown)     the camera delta seconds later (camera undefined: a new one). car: { place, heading,
//                                                    look, look_up }; shown: { road, traffic, below } as in scene.js draw_drive
//   view_space(camera)                               the camera's own space in the world, a matrix: the car's middle on the ground, z
//                                                    backwards; "hood" has the car's own space instead
//   view_eyes(camera)                                { eye, forward, right, up } in that space, field (degrees, upright)
//
// The camera behind comes round after the car a little later, so one sees the car turn. A wall or a bus in its place pushes it nearer to
// the car; a post does not.
import { multiply, translation, rotation_x, rotation_y } from "lib/ui/matrix.js"
import { kind_at, SOLID } from "game/road/road.js"
import { boxes_of } from "game/traffic/traffic.js"
import { turned, mixed, turned_by } from "game/road/space.js"

export const VIEWS = ["driver", "hood", "behind", "above"]

// back, up: where the camera stands from the car's middle, metres; aim: the place ahead of the middle it looks at, on a TV and where a
// phone's buttons lie over the picture, and how high that is; follows: how much later it comes round, seconds
const CAMERAS = {
	hood: { back: -0.95, up: 1.22, aim: 9.5, aim_alone: 8, aim_up: 0, field: 52, follows: 0 },
	behind: { back: 7.2, up: 2.9, aim: 1.8, aim_alone: -0.4, aim_up: 1, field: 56, follows: 0.35 },
	above: { back: 14, up: 30, aim: 4, aim_alone: 1.5, aim_up: 0, field: 52, follows: 0.6 },
}
const RADIANS = Math.PI / 180
// a car further away than this from where it was has been put somewhere else, metres
const JUMP = 15
// the camera rides over kerbs softly, seconds
const HEIGHT_SECONDS = 0.25
// it is pushed nearer at once, and goes back slowly, seconds
const NEARER_SECONDS = 0.12
const FURTHER_SECONDS = 0.8
// no nearer to the car's middle than this; looked for in steps; and a post thinner than this is no wall, metres
const NEAREST = 3
const STEP = 0.5
const WALL = 1.5
// vehicles whose half breadth is more than this are higher than the camera
const TALL = 1.1

export function view_after(name) {
	return VIEWS[(VIEWS.indexOf(name) + 1) % VIEWS.length]
}

// whether a bus or a lorry stands at a place
function in_vehicle(boxes, x, z) {
	return boxes.some(function covers(box) {
		const along = (x - box.x) * box.way_x + (z - box.z) * box.way_z
		const across = (z - box.z) * box.way_x - (x - box.x) * box.way_z
		return Math.abs(along) < box.half_long + 0.4 && Math.abs(across) < box.half_wide + 0.4
	})
}

// how far behind the car there is room for the camera, at most back
function room_behind(car, heading, back, shown) {
	const boxes = shown.traffic === undefined ? [] : boxes_of(shown.traffic).filter((box) => box.half_wide > TALL)
	const way = heading * RADIANS
	let thick = 0
	let room = back
	for (let far = NEAREST; far <= back + STEP && room === back; far += STEP) {
		const x = car.place[0] - Math.sin(way) * far
		const z = car.place[2] + Math.cos(way) * far
		thick = shown.road !== undefined && kind_at(shown.road, x, z, car.place[1]) === SOLID ? thick + STEP : 0
		if (thick >= WALL || in_vehicle(boxes, x, z)) {
			room = Math.max(NEAREST, far - STEP - thick)
		} else {
			// free, or something thin
		}
	}
	return room
}

export function follow_view(camera, name, car, delta, shown) {
	const { back, follows } = CAMERAS[name]
	const alone = shown.below !== undefined
	const anew = camera === undefined || camera.name !== name || Math.hypot(camera.place[0] - car.place[0], camera.place[2] - car.place[2]) > JUMP
	const heading = anew || follows === 0 ? car.heading : camera.heading + turned_by(camera.heading, car.heading) * (1 - Math.exp(-delta / follows))
	const room = back > 0 ? room_behind(car, heading, back, shown) : back
	const height = anew ? car.place[1] : mixed(camera.place[1], car.place[1], 1 - Math.exp(-delta / HEIGHT_SECONDS))
	return {
		name, alone, heading, look: car.look, look_up: car.look_up,
		place: [car.place[0], height, car.place[2]],
		back: anew ? room : mixed(camera.back, room, 1 - Math.exp(-delta / (room < camera.back ? NEARER_SECONDS : FURTHER_SECONDS))),
	}
}

export function view_space(camera) {
	// a head turned to a side goes round the car
	return multiply(translation(...camera.place), rotation_y(-(camera.heading + camera.look) * RADIANS))
}

export function view_eyes(camera) {
	const { up, aim, aim_alone, aim_up, field } = CAMERAS[camera.name]
	const ahead = camera.back + (camera.alone ? aim_alone : aim)
	const down = Math.atan2(up - aim_up, ahead)
	const head = multiply(rotation_y(camera.name === "hood" ? -camera.look * RADIANS : 0), rotation_x(camera.look_up * RADIANS - down))
	return { eye: [0, up, camera.back], forward: turned(head, [0, 0, -1]), right: turned(head, [1, 0, 0]), up: turned(head, [0, 1, 0]), field }
}
