// game/city/unpack_worker.js — packs and their models fetched and unpacked beside the page, so that it goes on drawing. world.js asks:
//
//   { number, kind: "pack", file, models, detail: { rich, close } }     answered with what city.js city_of takes
//   { number, kind: "plants", file, side }                              the leaves' picture: { pixels, side }
//   { number, kind: "bytes", file }                                     the file as it is
//
// Its answers: { number, bytes, all } while a file comes, so many more of so many; { number, answer } or { number, problem } at the end.
//
// A pack: its record's length (u32), the record as JSON, one deflate stream: every square's corners and triangles, the placed things, the
// light in the air, the pictured things' pictures. A file of models: the same, its record { name: [where, corners, triangles] }. What is
// used by many packs (models/shared.bin) is kept here unpacked.
import { levels_of, pictured_of } from "game/city/city_pack.js"

const CORNER_BYTES = 20
const PLACED_BYTES = 40
const PART_CORNER_BYTES = 40
const SHARED = "models/shared.bin"
// a model's columns: seven measures' low and step first
const MEASURES = 7
const HEAD_BYTES = 56

let shared

async function read_file(number, file) {
	const response = await fetch(new URL(file, self.location.origin))
	if (response.ok) {
		const all = Number(response.headers.get("content-length"))
		const reader = response.body.getReader()
		const pieces = []
		let size = 0
		let piece = await reader.read()
		while (piece.done === false) {
			pieces.push(piece.value)
			size += piece.value.length
			self.postMessage({ number, bytes: piece.value.length, all })
			piece = await reader.read()
		}
		return joined(pieces, size)
	} else {
		throw new Error(`the server answered ${response.status}`)
	}
}

function joined(pieces, size) {
	const all = new Uint8Array(size)
	let at = 0
	for (const piece of pieces) {
		all.set(piece, at)
		at += piece.length
	}
	return all
}

// a deflate stream that unpacks to exactly so many bytes
async function inflated(packed, size) {
	const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader()
	const all = new Uint8Array(size)
	let at = 0
	let piece = await reader.read()
	while (piece.done === false) {
		all.set(piece.value, at)
		at += piece.value.length
		piece = await reader.read()
	}
	if (at === size) {
		return all
	} else {
		throw new Error(`unpacked to ${at} bytes instead of ${size}`)
	}
}

// a file's record and what lies behind it
function record_of(bytes) {
	const length = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true)
	return { record: JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length))), packed: bytes.subarray(4 + length) }
}

function model_size(corners, triangles) {
	return HEAD_BYTES + corners * 26 + triangles * 6
}

// a file of models: { rows, columns }
async function read_models(number, folder, file) {
	const { record, packed } = record_of(await read_file(number, `${folder}${file}`))
	const size = Object.values(record).reduce((most, [at, corners, triangles]) => Math.max(most, at + model_size(corners, triangles)), 0)
	return { rows: record, columns: await inflated(packed, size) }
}

async function models_for(number, folder, files) {
	const libraries = []
	for (const file of files) {
		if (file === SHARED) {
			shared ??= read_models(number, folder, file)
			libraries.push(await shared)
		} else {
			libraries.push(await read_models(number, folder, file))
		}
	}
	return libraries
}

// ---------------------------------------------------------------------------
// The columns
// ---------------------------------------------------------------------------

// the first wanted of a square's count corners. Each measure is a run of steps from the corner before, of 16 bits whose low bytes and
// high bytes stand apart; then the normal's three bytes, the extra one, the colour's three and the material, each a run of its own
function unpack_corners(stream, [from, count], wanted, { step, origin }, drawn, to) {
	const metres = new Float32Array(drawn.buffer, to, wanted * CORNER_BYTES / 4)
	for (let axis = 0; axis < 3; axis += 1) {
		const low = from + axis * 2 * count
		const high = low + count
		let place = 0
		for (let index = 0; index < wanted; index += 1) {
			place = (place + stream[low + index] + stream[high + index] * 256) & 65535
			metres[index * 5 + axis] = origin[axis] + place / step
		}
	}
	for (let column = 0; column < 8; column += 1) {
		const run = from + (6 + column) * count
		let at = to + 12 + column
		for (let index = 0; index < wanted; index += 1) {
			drawn[at] = stream[run + index]
			at += CORNER_BYTES
		}
	}
}

// the first wanted of count corners of triangles, each told by how many new corners ago it came first
function unpack_triangles(stream, from, count, first_corner, triangles) {
	let next_new = 0
	for (let index = 0; index < triangles.length; index += 1) {
		const back = stream[from + index] + stream[from + count + index] * 256
		triangles[index] = first_corner + next_new - back
		next_new += back === 0 ? 1 : 0
	}
}

// one model, its triangles counted from the pack's first corner
function unpack_model({ columns, row: [at, corners, triangles] }, first_corner, metres, bytes, numbers) {
	const head = new DataView(columns.buffer, columns.byteOffset + at, HEAD_BYTES)
	let from = at + HEAD_BYTES
	for (let measure = 0; measure < MEASURES; measure += 1) {
		const low = head.getInt32(measure * 8, true)
		const step = head.getUint32(measure * 8 + 4, true)
		let steps = 0
		for (let index = 0; index < corners; index += 1) {
			steps = (steps + columns[from + index] + columns[from + corners + index] * 256) & 65535
			metres[(first_corner + index) * 10 + measure] = (low + steps * step) / 4096
		}
		from += 2 * corners
	}
	for (let column = MEASURES * 4; column < PART_CORNER_BYTES; column += 1) {
		let value = 0
		for (let index = 0; index < corners; index += 1) {
			value = (value + columns[from + index]) & 255
			bytes[(first_corner + index) * PART_CORNER_BYTES + column] = value
		}
		from += corners
	}
	unpack_triangles(columns, from, triangles * 3, first_corner, numbers)
}

// the leaves' picture: its four bytes a dot, each kept as a plane of its own
function unpack_leaves(stream, side) {
	const count = side * side
	const pixels = new Uint8Array(count * 4)
	for (let plane = 0; plane < 4; plane += 1) {
		const run = plane * count
		for (let index = 0; index < count; index += 1) {
			pixels[index * 4 + plane] = stream[run + index]
		}
	}
	return { pixels, side }
}

// ---------------------------------------------------------------------------
// The light in the air
// ---------------------------------------------------------------------------

// cells of light, { from, cell, cells, across, width, height, light, side (four bytes a cell each), dim (a cell's mean) }; a pack without
// any lies under an open sky
function read_light(bytes) {
	let light
	if (bytes.length > 0) {
		const length = new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true)
		const record = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)))
		const size = record.width * record.height * 4
		const cells = bytes.subarray(4 + length, 4 + length + size)
		light = { ...record, light: cells, side: bytes.subarray(4 + length + size, 4 + length + 2 * size), dim: dim_of(cells), everywhere: false }
	} else {
		const open = new Uint8Array([104, 104, 104, 255, 104, 104, 104, 255])
		light = { from: [0, 0, 0], cell: [1000, 1000, 1000], cells: [1, 2, 1], across: 1, width: 1, height: 2, light: open, side: new Uint8Array([128, 170, 128, 255, 128, 170, 128, 255]), dim: dim_of(open), everywhere: true }
	}
	return light
}

function dim_of(cells) {
	const dim = new Uint8Array(cells.length / 4)
	for (let index = 0; index < dim.length; index += 1) {
		dim[index] = (cells[index * 4] + cells[index * 4 + 1] + cells[index * 4 + 2] + 1) / 3
	}
	return dim
}

// ---------------------------------------------------------------------------
// A pack
// ---------------------------------------------------------------------------

// how many of a square's corners and triangles this detail has a use for: one that never draws level 3 does not even unpack it
function wanted_of(square, detail) {
	return detail.close > 0 || square.levels === undefined ? [square.corners[1], square.triangles[1]] : [square.levels.corners, square.triangles[2]]
}

// the pack's models found in the libraries and given their places, one after the other
function place_models(record, libraries) {
	let corners = 0
	let triangles = 0
	const models = record.parts.map(function place_model(part) {
		const name = part.model ?? part.name
		const library = libraries.find(({ rows }) => rows[name] !== undefined)
		if (library !== undefined) {
			const row = library.rows[name]
			const placed = { columns: library.columns, row, first_corner: corners, first_triangle: triangles }
			part.triangles = [triangles, row[2]]
			corners += row[1]
			triangles += row[2]
			return placed
		} else {
			throw new Error(`no file has the model "${name}"`)
		}
	})
	record.part_corners = corners
	record.part_triangles_from = corners * PART_CORNER_BYTES
	return { models, size: record.part_triangles_from + triangles * 12 }
}

async function read_pack({ number, folder, file, models: model_files, detail }) {
	const [bytes, libraries] = await Promise.all([read_file(number, `${folder}${file}`), models_for(number, folder, model_files)])
	const { record, packed } = record_of(bytes)
	record.squares = record.squares.filter((square) => (square.rich ?? 0) <= detail.rich)
	const things = pictured_of(record, detail)
	const stream = await inflated(packed, stream_size(record))
	const { models, size: parts_size } = place_models(record, libraries)
	// faces first, then the models, then bytes as they are
	const faces = []
	let end = 0
	function place_faces(of, corners, triangles, [wanted_corners, wanted_triangles]) {
		faces.push({ of, corners, triangles, wanted_corners, wanted_triangles, to: end })
		end += wanted_corners * CORNER_BYTES + wanted_triangles * 12
		return faces.length - 1
	}
	const planned = record.squares.map(function plan_square(square) {
		const whole = square.levels?.whole
		return square.triangles === undefined ? undefined : {
			own: place_faces(square, square.corners, square.triangles, wanted_of(square, detail)),
			whole: whole === undefined ? undefined : place_faces(square, whole.corners, whole.triangles, [whole.corners[1], whole.triangles[1]]),
		}
	})
	const planned_things = things.map(({ layers }) => layers.map((layer) => place_faces(layer, layer.corners, layer.triangles, [layer.corners[1], layer.triangles[1]])))
	const parts_to = end
	end += parts_size
	function place_run(size) {
		const at = end
		end += Math.ceil(size / 4) * 4
		return at
	}
	const light_to = place_run(record.light_at[1])
	const runs = things.map(({ pictures, layers }) => ({ pictures: pictures.map(({ at }) => place_run(at[1])), spots: layers.map(({ spots }) => place_run(spots[1])) }))
	const drawn = new Uint8Array(end)

	function copied([from, size], to) {
		drawn.set(stream.subarray(from, from + size), to)
		return drawn.subarray(to, to + size)
	}
	function faces_at(place) {
		const { of, corners, triangles, wanted_corners, wanted_triangles, to } = faces[place]
		const numbers = new Uint32Array(drawn.buffer, to + wanted_corners * CORNER_BYTES, wanted_triangles * 3)
		unpack_corners(stream, corners, wanted_corners, of, drawn, to)
		unpack_triangles(stream, triangles[0], triangles[1] * 3, 0, numbers)
		return { corners: drawn.subarray(to, to + wanted_corners * CORNER_BYTES), triangles: numbers }
	}
	const squares = planned.map(function square_of(place, index) {
		let answer
		if (place !== undefined) {
			const own = faces_at(place.own)
			answer = { ...own, count: own.triangles.length, ...levels_of(record.squares[index]), whole: place.whole === undefined ? undefined : faces_at(place.whole) }
		} else {
			// only things stand there
		}
		return answer
	})
	const pictured = things.map(({ pictures, layers, ...told }, index) => ({
		...told,
		pictures: pictures.map(({ side, at }, place) => ({ side, pixels: copied(at, runs[index].pictures[place]) })),
		layers: layers.map(({ seen, spots }, place) => ({ seen, ...faces_at(planned_things[index][place]), spots: copied(spots, runs[index].spots[place]) })),
	}))
	const parts = drawn.subarray(parts_to, parts_to + parts_size)
	const metres = new Float32Array(drawn.buffer, parts_to, record.part_corners * PART_CORNER_BYTES / 4)
	for (const model of models) {
		unpack_model(model, model.first_corner, metres, parts, new Uint32Array(drawn.buffer, parts_to + record.part_triangles_from + model.first_triangle * 12, model.row[2] * 3))
	}
	const kept = stream.slice(record.placed_at[0], record.placed_at[0] + record.placed * PLACED_BYTES)
	return { drawn, kept, record, squares, pictured, parts, placed: kept, light: read_light(copied(record.light_at, light_to)), leaves: undefined }
}

// how long a pack's stream is unpacked: the light in the air is its end (cut_route.py)
function stream_size({ light_at }) {
	return light_at[0] + light_at[1]
}

async function answer_of(asked) {
	let answer
	if (asked.kind === "pack") {
		answer = await read_pack(asked)
	} else if (asked.kind === "plants") {
		answer = unpack_leaves(await inflated(await read_file(asked.number, `${asked.folder}${asked.file}`), asked.side * asked.side * 4), asked.side)
	} else {
		answer = await read_file(asked.number, `${asked.folder}${asked.file}`)
	}
	return answer
}

self.onmessage = async ({ data }) => {
	try {
		const answer = await answer_of(data)
		const handed = data.kind === "pack" ? [answer.drawn.buffer, answer.kept.buffer] : [(answer.pixels ?? answer).buffer]
		self.postMessage({ number: data.number, answer }, handed)
	} catch (error) {
		if (data.models?.includes(SHARED)) {
			// asked for again with the next pack
			shared = undefined
		} else {
			// nothing kept of it
		}
		self.postMessage({ number: data.number, problem: error.message })
	}
}
