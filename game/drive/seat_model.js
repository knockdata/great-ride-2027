// game/drive/seat_model.js — the inside of the car, read from assets/models/seat.bin: the length of a record, the record as JSON, the corners (ten
// numbers each: x y z, normal, u v, material, daylight), the triangles.
//
//   read_seat(bytes)       { record, corners (Float32Array), triangles (Uint32Array) }
//   seat_on_gpu(seat)      { corners (a buffer), parts: { name: { triangles (a buffer), count } } }
//
// Car space, everywhere in the seat's files: metres, x to the right, y up from the street, z backwards, from the car's
// middle on the ground.
import { buffer } from "lib/ui/gpu.js"

const CORNER_NUMBERS = 10
// where a corner's material stands, and two of them (seat_shader.js made_of)
const MATERIAL = 8
const HANDLE = 15
const BLACK = 0

// the right stalk's handle has nothing to turn on here: plain black, not the amber that a thumb looks for
function plain_stalk({ record, corners, triangles }) {
	const numbers = new Float32Array(corners.buffer)
	const part = record.parts.find(({ name }) => name === "stalk_right")
	for (const corner of new Uint32Array(triangles.buffer, part.first * 4, part.count)) {
		numbers[corner * CORNER_NUMBERS + MATERIAL] = numbers[corner * CORNER_NUMBERS + MATERIAL] === HANDLE ? BLACK : numbers[corner * CORNER_NUMBERS + MATERIAL]
	}
}

export function read_seat(bytes) {
	const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true)
	const record = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)))
	const from = 4 + length
	const corner_bytes = record.corners * CORNER_NUMBERS * 4
	const seat = { record, corners: bytes.slice(from, from + corner_bytes), triangles: bytes.slice(from + corner_bytes, from + corner_bytes + record.triangles * 12) }
	plain_stalk(seat)
	return seat
}

export function seat_on_gpu(seat) {
	const parts = {}
	for (const part of seat.record.parts) {
		parts[part.name] = { triangles: buffer(seat.triangles.slice(part.first * 4, (part.first + part.count) * 4)), count: part.count }
	}
	return { corners: buffer(seat.corners), parts }
}
