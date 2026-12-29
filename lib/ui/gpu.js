// lib/ui/gpu.web.js — lib/ui/gpu.h on WebGPU. Shaders are WGSL: the same
// source natively goes through foundation/04_shader's wgsl_metal.c, so one .wgsl
// file draws on both. Its bindings follow that translation's model, read
// from the source here:
//
//   vertex inputs   @location(n), floats interleaved in location order from
//                   draw's vertices (natively buffer(0))
//   var<uniform>    draw's uniforms (a Float32Array), at the WGSL offsets
//   textures        draw's images, in declaration order
//   samplers        the draw's first image's (image_shaped's wrap and filter; one linear,
//                   repeating sampler otherwise)
//   var<storage>    draw's buffers, in declaration order
//
// A pass writes every draw's uniforms into one buffer, kept from pass to pass, each draw's at its
// own offset (UNIFORM_ALIGN apart, zeros past what it gave up to its shader's struct), bound with a
// dynamic offset; a draw's bind groups are made once for its pipeline, images and buffers, and
// kept; what a draw sets as the one before it did is not set again.
//
// What differs from native: a target is drawn 4× multisampled as natively (a depth_only one
// once, sampled as a texture_depth_2d; a sampler_comparison is a less-equal linear one);
// WebGPU compiles a pipeline in the background, so pipeline() does not throw
// its compile errors: compiled(pipeline) answers them, in pipeline()'s words
// ("shader: L:C: error: what" on the WGSL's lines), "" when it compiled; a draw of a pipeline not
// made yet, or that failed, is left out of its pass (the rest of the pass drawn); a shader that
// samples a depth texture with a sampler that does not compare has its samplers not filter (WebGPU's
// rule); a Metal source is refused.
//
// Without WebGPU a page shows that it cannot draw (game/drive/page.js): nothing here is called.
import { request_device } from "lib/ui/device.js"
import { gpu_texture_of } from "lib/ui/canvas.js"

const device = await request_device()
const SAMPLES = 4
const FORMAT = "rgba8unorm"
// an hdr target's colours (gpu.h): 16-bit floats
const HDR_FORMAT = "rgba16float"
// a target's depth, and with a stencil beside it: 32-bit floats where the device has them (device.js)
const DEPTH_FORMAT = "depth32float"
const STENCIL_FORMAT = device?.features.has("depth32float-stencil8") ? "depth32float-stencil8" : "depth24plus-stencil8"
let sampler
let nearest
let comparing
let white_image
let empty_buffer

function need_device(name) {
	if (device === undefined) {
		throw new Error(`${name}: this browser has no WebGPU`)
	}
}

function nearest_sampler() {
	if (nearest === undefined) {
		nearest = device.createSampler({ magFilter: "nearest", minFilter: "nearest", addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat" })
	}
	return nearest
}

// a sampler_comparison's: linear, the edges clamped, less or equal (as natively)
function comparison_sampler() {
	if (comparing === undefined) {
		comparing = device.createSampler({ magFilter: "linear", minFilter: "linear", compare: "less-equal" })
	}
	return comparing
}

function shared_sampler() {
	if (sampler === undefined) {
		sampler = device.createSampler({ magFilter: "linear", minFilter: "linear", addressModeU: "repeat", addressModeV: "repeat", addressModeW: "repeat" })
	}
	return sampler
}

// how an image is sampled, as natively (platform/gpu_backend.h): wrap across + 3 × wrap down + 9 ×
// filter (0 linear in a level, 1 nearest, 2 trilinear)
const WRAPS = ["repeat", "clamp-to-edge", "mirror-repeat"]
const samplers = new Map()

function sampling_of(options) {
	const wraps = { repeat: 0, clamp: 1, mirror: 2 }
	const filters = { linear: 0, nearest: 1, trilinear: 2 }
	const filter = filters[options.filter] ?? 0
	return (wraps[options.wrap_u] ?? 0) + 3 * (wraps[options.wrap_v] ?? 0) + 9 * filter + ((options.anisotropy ?? 1) > 1 && filter !== 1 ? 27 : 0)
}

// the sampler of a sampling, made once; 0 the shared one
function sampler_of(sampling) {
	let result = shared_sampler()
	if (sampling > 0) {
		if (samplers.has(sampling) === false) {
			const filter = Math.floor((sampling % 27) / 9)
			const anisotropic = sampling >= 27
			const near = filter === 1 ? "nearest" : "linear"
			samplers.set(sampling, device.createSampler({ magFilter: near, minFilter: near, mipmapFilter: filter === 2 || anisotropic ? "linear" : "nearest", maxAnisotropy: anisotropic ? 4 : 1, addressModeU: WRAPS[sampling % 3], addressModeV: WRAPS[Math.floor(sampling / 3) % 3], addressModeW: "repeat" }))
		}
		result = samplers.get(sampling)
	}
	return result
}

// ---------------------------------------------------------------------------
// Buffers, targets, images
// ---------------------------------------------------------------------------

function bytes_of(data) {
	return data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

// a GPU buffer holding bytes, its size rounded up to whole 16 bytes (at least minimum)
function filled_buffer(bytes, usage, minimum) {
	const size = Math.max(minimum, Math.ceil(bytes.length / 16) * 16)
	const created = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST })
	const padded = new Uint8Array(size)
	padded.set(bytes)
	device.queue.writeBuffer(created, 0, padded)
	return created
}

export function buffer(data) {
	need_device("buffer")
	const usage = GPUBufferUsage.VERTEX | GPUBufferUsage.INDEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC
	return { gpu_buffer: filled_buffer(bytes_of(data), usage, 16) }
}

// options { depth_only }: a depth alone, one sample a pixel, which a draw binds as an image;
// { hdr }: colours of 16-bit floats; { stencil }: a stencil beside its depth
export function target(width, height, options) {
	need_device("target")
	const size = [Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height))]
	let made
	if (options?.depth_only === true) {
		made = { width: size[0], height: size[1], depth_only: true, depth: device.createTexture({ size, format: DEPTH_FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }) }
	} else {
		made = colour_target(size, options?.hdr === true, options?.stencil === true)
	}
	return made
}

function colour_target(size, hdr, stencil) {
	const format = hdr ? HDR_FORMAT : FORMAT
	return {
		width: size[0],
		height: size[1],
		hdr,
		stencil,
		color: device.createTexture({ size, format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC }),
		samples: device.createTexture({ size, format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT }),
		depth: device.createTexture({ size, format: stencil ? STENCIL_FORMAT : DEPTH_FORMAT, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT }),
		canvas: undefined,
	}
}

// { image, width, height } for canvas.image: the target's colour copied onto a
// WebGPU canvas the 2D canvas draws from (gpu_texture: for another draw's images)
export function texture(drawn) {
	if (drawn.depth_only === true) {
		throw new Error("texture: a depth_only target has no colour (a draw binds the target itself)")
	}
	let result
	if (drawn.hdr === true) {
		// floats: for another draw's images only, no canvas shows them
		result = { image: undefined, width: drawn.width, height: drawn.height, gpu_texture: drawn.color }
	} else {
		if (drawn.canvas === undefined) {
			const element = document.createElement("canvas")
			element.width = drawn.width
			element.height = drawn.height
			const context = element.getContext("webgpu")
			context.configure({ device, format: FORMAT, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST, alphaMode: "premultiplied" })
			drawn.canvas = { element, context }
		}
		const encoder = device.createCommandEncoder()
		encoder.copyTextureToTexture({ texture: drawn.color }, { texture: drawn.canvas.context.getCurrentTexture() }, [drawn.width, drawn.height])
		device.queue.submit([encoder.finish()])
		result = { image: drawn.canvas.element, width: drawn.width, height: drawn.height, gpu_texture: drawn.color }
	}
	return result
}

export function image(pixels, width, height) {
	need_device("image")
	const size = [Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height))]
	if (pixels.byteLength < size[0] * size[1] * 4) {
		throw new RangeError(`image: ${pixels.byteLength} bytes, ${size[0] * size[1] * 4} needed`)
	}
	const created = device.createTexture({ size, format: FORMAT, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
	device.queue.writeTexture({ texture: created }, bytes_of(pixels), { bytesPerRow: size[0] * 4, rowsPerImage: size[1] }, size)
	return { gpu_texture: created, dimension: "2d" }
}

const shapes = { "2d": "2d", cube: "cube", array: "2d-array", "3d": "3d" }
const texels = { float: "rgba8unorm", uint: "rgba8uint", int: "rgba8sint", depth: "depth32float" }

// each mipmap level of a texture after the first drawn from the one before, linear (WebGPU makes none
// itself): a triangle over the level, sampling the level above
const MIPMAP_WGSL = `
@group(0) @binding(0) var above: texture_2d<f32>;
@group(0) @binding(1) var above_sampler: sampler;
struct Corner {
	@builtin(position) position: vec4f,
	@location(0) uv: vec2f,
}
@vertex fn mipmap_vertex(@builtin(vertex_index) index: u32) -> Corner {
	let uv = vec2f(f32((index << 1u) & 2u), f32(index & 2u));
	var corner: Corner;
	corner.position = vec4f(uv * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
	corner.uv = uv;
	return corner;
}
@fragment fn mipmap_fragment(corner: Corner) -> @location(0) vec4f {
	return textureSample(above, above_sampler, corner.uv);
}
`
let mipmap_pipeline
let mipmap_sampler

function make_mipmaps(texture, levels) {
	if (mipmap_pipeline === undefined) {
		const module = device.createShaderModule({ code: MIPMAP_WGSL })
		mipmap_pipeline = device.createRenderPipeline({ layout: "auto", vertex: { module, entryPoint: "mipmap_vertex" }, fragment: { module, entryPoint: "mipmap_fragment", targets: [{ format: FORMAT }] }, primitive: { topology: "triangle-list" } })
		mipmap_sampler = device.createSampler({ magFilter: "linear", minFilter: "linear" })
	}
	const encoder = device.createCommandEncoder()
	for (let level = 1; level < levels; level += 1) {
		const source = texture.createView({ baseMipLevel: level - 1, mipLevelCount: 1 })
		const group = device.createBindGroup({ layout: mipmap_pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: source }, { binding: 1, resource: mipmap_sampler }] })
		const pass = encoder.beginRenderPass({ colorAttachments: [{ view: texture.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: "clear", storeOp: "store", clearValue: [0, 0, 0, 0] }] })
		pass.setPipeline(mipmap_pipeline)
		pass.setBindGroup(0, group)
		pass.draw(3)
		pass.end()
	}
	device.queue.submit([encoder.finish()])
}

// { width, height, layers, shape, texel, writable } as gpu.h says ("depth": one 2D layer of 32-bit floats)
export function image_shaped(pixels, options) {
	need_device("image_shaped")
	const width = Math.max(1, Math.floor(options.width ?? 1))
	const height = Math.max(1, Math.floor(options.height ?? 1))
	const shape = options.shape ?? "2d"
	const layers = shape === "cube" ? 6 : Math.max(1, Math.floor(options.layers ?? 1))
	const format = texels[options.texel ?? "float"]
	if (format === undefined) {
		throw new Error(`image_shaped: texel "${options.texel}" is not available in the browser`)
	}
	const layer_bytes = width * height * 4
	if (pixels.byteLength < layer_bytes * layers) {
		throw new RangeError(`image: ${pixels.byteLength} bytes, ${layer_bytes * layers} needed`)
	}
	let usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
	if (options.writable === true) {
		usage = usage | GPUTextureUsage.STORAGE_BINDING
	}
	const size = format === "depth32float" ? [width, height, 1] : [width, height, layers]
	const levels = shape === "2d" && format === "rgba8unorm" && options.mipmaps === true ? Math.floor(Math.log2(Math.max(width, height))) + 1 : 1
	if (levels > 1) {
		usage = usage | GPUTextureUsage.RENDER_ATTACHMENT
	}
	const created = device.createTexture({ size, format, usage, dimension: shape === "3d" ? "3d" : "2d", mipLevelCount: levels })
	device.queue.writeTexture({ texture: created }, bytes_of(pixels), { bytesPerRow: width * 4, rowsPerImage: height }, size)
	if (levels > 1) {
		make_mipmaps(created, levels)
	}
	return { gpu_texture: created, dimension: shapes[shape] ?? "2d", sampling: sampling_of(options) }
}

// ---------------------------------------------------------------------------
// WGSL read for its bindings and vertex inputs
// ---------------------------------------------------------------------------

function without_comments(source) {
	return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
}

// text split at the commas outside <> and ()
function top_level_parts(text) {
	const parts = []
	let depth = 0
	let start = 0
	for (let index = 0; index < text.length; index++) {
		const character = text[index]
		if (character === "<" || character === "(") {
			depth += 1
		} else if (character === ">" || character === ")") {
			depth -= 1
		} else if (character === "," && depth === 0) {
			parts.push(text.slice(start, index))
			start = index + 1
		}
	}
	parts.push(text.slice(start))
	return parts.map((part) => part.trim()).filter((part) => part !== "")
}

// each module-scope var with @group and @binding: { group, binding, kind, type, writable }
function scan_bindings(text) {
	const found = []
	const pattern = /((?:@\w+\s*\([^)]*\)\s*)+)var(?:\s*<([^>]*)>)?\s+(\w+)\s*:\s*([^;]+);/g
	for (const match of text.matchAll(pattern)) {
		const group = match[1].match(/@group\s*\(\s*(\d+)\s*\)/)
		const binding = match[1].match(/@binding\s*\(\s*(\d+)\s*\)/)
		if (group !== null && binding !== null) {
			const space = (match[2] ?? "").replace(/\s/g, "")
			const type = match[4].trim()
			let kind = "texture"
			if (space === "uniform") {
				kind = "uniform"
			} else if (space.startsWith("storage")) {
				kind = "storage"
			} else if (type.startsWith("sampler")) {
				kind = "sampler"
			} else if (type.startsWith("texture_storage")) {
				kind = "storage_texture"
			}
			found.push({ group: Number(group[1]), binding: Number(binding[1]), kind, type, name: match[3], writable: space.includes("read_write") })
		}
	}
	return found
}

const texture_views = { texture_2d: "2d", texture_cube: "cube", texture_2d_array: "2d-array", texture_3d: "3d", texture_depth_2d: "2d", texture_multisampled_2d: "2d", texture_storage_2d: "2d", texture_storage_2d_array: "2d-array", texture_storage_3d: "3d" }

function binding_layout(found) {
	const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
	const name = found.type.match(/^\w+/)[0]
	let entry
	if (found.kind === "uniform") {
		entry = { binding: found.binding, visibility: both, buffer: { type: "uniform", hasDynamicOffset: true } }
	} else if (found.kind === "storage") {
		// a storage buffer a shader writes is the fragment stage's only (WebGPU)
		entry = { binding: found.binding, visibility: found.writable ? GPUShaderStage.FRAGMENT : both, buffer: { type: found.writable ? "storage" : "read-only-storage" } }
	} else if (found.kind === "sampler") {
		// a depth texture is read with a sampler that does not filter (WebGPU's rule): the shader's samplers then are
		entry = { binding: found.binding, visibility: both, sampler: { type: name === "sampler_comparison" ? "comparison" : (found.depth_read ? "non-filtering" : "filtering") } }
	} else if (found.kind === "storage_texture") {
		const format = found.type.match(/<\s*(\w+)/)?.[1] ?? FORMAT
		entry = { binding: found.binding, visibility: GPUShaderStage.FRAGMENT, storageTexture: { access: found.type.includes("read_write") ? "read-write" : "write-only", format, viewDimension: texture_views[name] ?? "2d" } }
	} else {
		const scalar = found.type.match(/<\s*(\w+)/)?.[1] ?? "f32"
		const sample_type = name === "texture_depth_2d" ? "depth" : scalar === "u32" ? "uint" : scalar === "i32" ? "sint" : "float"
		entry = { binding: found.binding, visibility: both, texture: { sampleType: sample_type, viewDimension: texture_views[name] ?? "2d", multisampled: name === "texture_multisampled_2d" } }
	}
	return entry
}

// WGSL's size and alignment of a type (its memory layout), undefined for one not known here
const scalars = { f32: 4, i32: 4, u32: 4, f16: 2, bool: 4 }
const vector_suffixes = { f: "f32", i: "i32", u: "u32", h: "f16" }

function type_layout(type, structs) {
	let layout
	const vector = type.match(/^vec([234])(?:<\s*(\w+)\s*>|([fiuh]))$/)
	const matrix = type.match(/^mat([234])x([234])(?:<\s*(\w+)\s*>|([fh]))$/)
	const array = type.match(/^array<\s*(.+)\s*,\s*(\d+)u?\s*>$/)
	if (scalars[type] !== undefined) {
		layout = { size: scalars[type], align: scalars[type] }
	} else if (vector !== null) {
		const count = Number(vector[1])
		const scalar = scalars[vector[2] ?? vector_suffixes[vector[3]]] ?? 4
		layout = { size: count * scalar, align: (count === 2 ? 2 : 4) * scalar }
	} else if (matrix !== null) {
		const column = type_layout(`vec${matrix[2]}<${matrix[3] ?? vector_suffixes[matrix[4]]}>`, structs)
		layout = { size: Number(matrix[1]) * Math.ceil(column.size / column.align) * column.align, align: column.align }
	} else if (array !== null) {
		const element = type_layout(array[1].trim(), structs)
		layout = element === undefined ? undefined : { size: Number(array[2]) * Math.ceil(element.size / element.align) * element.align, align: element.align }
	} else if (structs.has(type)) {
		layout = struct_layout(structs.get(type), structs)
	}
	return layout
}

// a struct's members laid out one after another, each at its alignment
function struct_layout(members, structs) {
	let size = 0
	let align = 1
	let known = true
	for (const member of members) {
		const layout = known ? type_layout(member.type, structs) : undefined
		if (layout === undefined || member.attributed) {
			known = false
		} else {
			size = Math.ceil(size / layout.align) * layout.align + layout.size
			align = Math.max(align, layout.align)
		}
	}
	return known ? { size: Math.ceil(size / align) * align, align } : undefined
}

// the bytes the shader's var<uniform> reads (its struct's size), or UNIFORM_LEAST when not known
function uniform_size(text, bindings) {
	const uniform = bindings.find((found) => found.kind === "uniform")
	const layout = uniform === undefined ? undefined : type_layout(uniform.type, scan_structs(text))
	return layout === undefined ? UNIFORM_LEAST : layout.size
}

// struct name → its members' { location, type }
function scan_structs(text) {
	const structs = new Map()
	for (const match of text.matchAll(/struct\s+(\w+)\s*\{([\s\S]*?)\}/g)) {
		structs.set(match[1], top_level_parts(match[2]).map(input_of))
	}
	return structs
}

// "@location(1) normal: vec3f" → { location: 1, type: "vec3f" }; location -1 for a built-in
function input_of(text) {
	const location = text.match(/@location\s*\(\s*(\d+)\s*\)/)
	const colon = text.lastIndexOf(":")
	return { location: location === null ? -1 : Number(location[1]), type: text.slice(colon + 1).trim(), attributed: /@(size|align)\b/.test(text) }
}

// the entry point's parameters as text
function parameters_of(text, name) {
	const found = text.match(new RegExp(`fn\\s+${name}\\s*\\(`))
	let parameters = ""
	if (found !== null) {
		const start = found.index + found[0].length
		let depth = 1
		let at = start
		while (at < text.length && depth > 0) {
			if (text[at] === "(") {
				depth += 1
			} else if (text[at] === ")") {
				depth -= 1
			}
			at += 1
		}
		parameters = text.slice(start, at - 1)
	}
	return parameters
}

function vertex_format(type) {
	const vector = type.match(/^vec([234])(?:<\s*(\w+)\s*>|([fiuh]))$/)
	let components = 1
	let scalar = type
	if (vector !== null) {
		components = Number(vector[1])
		scalar = vector[2] ?? { f: "f32", h: "f32", i: "i32", u: "u32" }[vector[3]]
	}
	const base = scalar === "i32" ? "sint32" : scalar === "u32" ? "uint32" : "float32"
	return { format: components === 1 ? base : `${base}x${components}`, components }
}

// the vertex buffer's layout: @location inputs, floats interleaved in location order
function vertex_layout(text, entry) {
	const structs = scan_structs(text)
	const inputs = []
	for (const parameter of top_level_parts(parameters_of(text, entry))) {
		const input = input_of(parameter)
		if (input.location >= 0) {
			inputs.push(input)
		} else if (structs.has(input.type)) {
			inputs.push(...structs.get(input.type).filter((member) => member.location >= 0))
		}
	}
	inputs.sort((one, other) => one.location - other.location)
	const attributes = []
	let offset = 0
	for (const input of inputs) {
		const { format, components } = vertex_format(input.type)
		attributes.push({ shaderLocation: input.location, offset, format })
		offset += components * 4
	}
	return attributes.length === 0 ? [] : [{ arrayStride: offset, attributes }]
}

// ---------------------------------------------------------------------------
// Pipelines and drawing
// ---------------------------------------------------------------------------

const blends = {
	premultiplied: { color: { srcFactor: "one", dstFactor: "one-minus-src-alpha" }, alpha: { srcFactor: "one", dstFactor: "one-minus-src-alpha" } },
	add: { color: { srcFactor: "one", dstFactor: "one" }, alpha: { srcFactor: "zero", dstFactor: "one" } },
}

// whether a depth texture of the shader is sampled with a sampler that does not compare (then every
// sampler of the shader is one that does not filter: WebGPU's rule); a textureLoad or a compare does not
function depth_sampled(text, bindings) {
	const names = bindings.filter((found) => found.kind === "texture" && found.type.startsWith("texture_depth")).map((found) => found.name)
	return names.some((name) => new RegExp(`\\b(textureSample|textureSampleLevel|textureSampleBias|textureSampleGrad|textureGather)\\s*\\(\\s*${name}\\s*,`).test(text))
}

// a stencil's face as WebGPU takes it from gpu.h's { compare, fail, depth_fail, pass }
function stencil_face(face) {
	return { compare: face?.compare ?? "always", failOp: face?.fail ?? "keep", depthFailOp: face?.depth_fail ?? "keep", passOp: face?.pass ?? "keep" }
}

// the depth test and write, the bias, and the stencil where the pipeline draws into a target with one
function depth_stencil_of(options) {
	const bias = options?.depth_bias ?? [0, 0]
	const stencil = options?.depth_only === true ? undefined : options?.stencil
	const described = { format: stencil !== undefined ? STENCIL_FORMAT : DEPTH_FORMAT, depthWriteEnabled: options?.depth_write !== false, depthCompare: options?.depth_test ?? "less", depthBias: bias[0] ?? 0, depthBiasSlopeScale: bias[1] ?? 0 }
	if (stencil !== undefined) {
		described.stencilFront = stencil_face(stencil.front)
		described.stencilBack = stencil_face(stencil.back)
		described.stencilReadMask = stencil.read_mask ?? 255
		described.stencilWriteMask = stencil.write_mask ?? 255
	}
	return described
}

// a blend option as WebGPU's blend: "premultiplied", "add", or { color: [source, destination,
// operation], alpha: […] }; undefined: written as it is
function blend_of(blend) {
	let result = blends[typeof blend === "string" ? blend : ""]
	if (typeof blend === "object") {
		result = { color: blend_part(blend.color), alpha: blend_part(blend.alpha) }
	}
	return result
}

// min and max take the factors one (WebGPU's rule; the factors do nothing there elsewhere)
function blend_part(part) {
	const operation = part?.[2] ?? "add"
	const ones = operation === "min" || operation === "max"
	return { srcFactor: ones ? "one" : (part?.[0] ?? "one"), dstFactor: ones ? "one" : (part?.[1] ?? "zero"), operation }
}

// options { blend, depth_write, depth_only, depth_bias, depth_test, color_write, stencil, hdr } as gpu.h says
export function pipeline(source, vertex, fragment, options) {
	need_device("pipeline")
	if (/@vertex|@fragment/.test(source) === false) {
		throw new Error("pipeline: the browser takes WGSL shaders (this source has no @vertex or @fragment)")
	}
	const text = without_comments(source)
	const bindings = scan_bindings(text)
	const depth_read = depth_sampled(text, bindings)
	for (const found of bindings) {
		found.depth_read = depth_read
	}
	const groups = []
	for (const found of bindings) {
		while (groups.length <= found.group) {
			groups.push([])
		}
		groups[found.group].push(binding_layout(found))
	}
	const layouts = groups.map((entries) => device.createBindGroupLayout({ entries }))
	device.pushErrorScope("validation")
	const module = device.createShaderModule({ code: source })
	const depth_only = options?.depth_only === true
	const described = {
		layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
		vertex: { module, entryPoint: vertex, buffers: vertex_layout(text, vertex) },
		primitive: { topology: "triangle-list", cullMode: "none" },
		depthStencil: depth_stencil_of(options),
		multisample: { count: depth_only ? 1 : SAMPLES },
	}
	if (depth_only === false) {
		const blend = blend_of(options?.blend)
		const written = { format: options?.hdr === true ? HDR_FORMAT : FORMAT, writeMask: options?.color_write ?? 15 }
		described.fragment = { module, entryPoint: fragment, targets: [blend === undefined ? written : { ...written, blend }] }
	} else if (fragment !== "") {
		described.fragment = { module, entryPoint: fragment, targets: [] }
	} else {
		// the depth is all it writes
	}
	const uniform_group = bindings.find((found) => found.kind === "uniform")?.group ?? -1
	const stencil_reference = depth_only || options?.stencil === undefined ? undefined : (options.stencil.reference ?? 0)
	const made = { gpu_pipeline: undefined, bindings, layouts, uniform_size: uniform_size(text, bindings), uniform_group, groups: new Map(), stencil_reference, said: undefined }
	made.said = made_in_background(made, module, described, device.popErrorScope())
	return made
}

// the pipeline made in the background (gpu_pipeline set once it is) → what the compiler said of it as
// pipeline() natively throws it, else the pipeline's own error; "" when it compiled. A draw of a
// pipeline not made (yet, or ever) is left out of its pass, so one shader that fails takes nothing
// else with it
let being_made = 0

async function made_in_background(made, module, described, scope) {
	being_made += 1
	const info = await module.getCompilationInfo()
	const failed = await scope
	const errors = info.messages.filter((message) => message.type === "error").map((message) => `${message.lineNum}:${message.linePos}: error: ${message.message}`)
	let said = ""
	if (errors.length > 0) {
		said = `shader: ${errors.join("\n")}`
	} else if (failed !== null) {
		said = `pipeline: ${failed.message}`
	} else {
		try {
			made.gpu_pipeline = await device.createRenderPipelineAsync(described)
		} catch (error) {
			said = `pipeline: ${error.message}`
		}
	}
	if (said !== "") {
		// its draws are left out, which nothing on the page tells
		console.log(`${described.fragment?.entryPoint ?? described.vertex.entryPoint}: ${said}`)
	} else {
		// it draws
	}
	being_made -= 1
	return said
}

// whether every pipeline that was asked for is made: until then what it draws is left out
export function all_made() {
	return being_made === 0
}

function pass_on(drawn, encoder, clear_color) {
	const clearing = clear_color !== undefined
	let pass
	if (drawn.depth_only === true) {
		pass = encoder.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: drawn.depth.createView(), depthLoadOp: clearing ? "clear" : "load", depthStoreOp: "store", depthClearValue: 1 } })
	} else {
		pass = colour_pass(drawn, encoder, clear_color)
	}
	return pass
}

function colour_pass(drawn, encoder, clear_color) {
	const clearing = clear_color !== undefined
	const depth = { view: drawn.depth.createView(), depthLoadOp: clearing ? "clear" : "load", depthStoreOp: "store", depthClearValue: 1 }
	if (drawn.stencil === true) {
		depth.stencilLoadOp = clearing ? "clear" : "load"
		depth.stencilStoreOp = "store"
		depth.stencilClearValue = 0
	}
	return encoder.beginRenderPass({
		colorAttachments: [{ view: drawn.samples.createView(), resolveTarget: drawn.color.createView(), loadOp: clearing ? "clear" : "load", storeOp: "store", clearValue: clear_color ?? [0, 0, 0, 1] }],
		depthStencilAttachment: depth,
	})
}

export function clear(drawn, color) {
	const encoder = device.createCommandEncoder()
	const list = Array.isArray(color) ? color : []
	pass_on(drawn, encoder, [list[0] ?? 0, list[1] ?? 0, list[2] ?? 0, list[3] ?? 1]).end()
	device.queue.submit([encoder.finish()])
}

function white() {
	if (white_image === undefined) {
		white_image = image(new Uint8Array([255, 255, 255, 255]), 1, 1)
	}
	return white_image
}

// an image draw() binds: image()'s, a target's texture, or load_texture's picture once it has
// loaded → { texture, dimension }
function texture_of(item, layout) {
	let texture = white().gpu_texture
	let dimension = layout.texture?.viewDimension ?? layout.storageTexture?.viewDimension ?? "2d"
	if (item?.depth_only === true) {
		texture = item.depth
		dimension = "2d"
	} else if (item?.image instanceof HTMLVideoElement) {
		// a video: its picture copied again at every draw, not the first copy kept
		texture = gpu_texture_of(device, item) ?? texture
	} else if (item?.gpu_texture !== undefined) {
		texture = item.gpu_texture
		dimension = item.dimension ?? dimension
	} else if (item?.image !== undefined) {
		texture = gpu_texture_of(device, item) ?? texture
	}
	return { texture, dimension }
}

// a number for each texture and buffer a bind group holds, which its key is made of
const numbers = new WeakMap()
let numbered = 0

function number_of(thing) {
	if (numbers.has(thing) === false) {
		numbered += 1
		numbers.set(thing, numbered)
	}
	return numbers.get(thing)
}

// the bind groups a texture or a buffer is in, [[a pipeline's groups, their key]]: they go with it, or each would keep the memory of all
// it was made of
const held_in = new WeakMap()

function hold(thing, groups, key) {
	if (held_in.has(thing)) {
		held_in.get(thing).push([groups, key])
	} else {
		held_in.set(thing, [[groups, key]])
	}
}

function destroy(thing) {
	for (const [groups, key] of held_in.get(thing) ?? []) {
		groups.delete(key)
	}
	held_in.delete(thing)
	thing.destroy()
}

// a texture's view of a dimension, made once
const views = new WeakMap()

function view_of(texture, dimension) {
	if (views.has(texture) === false) {
		views.set(texture, new Map())
	}
	const made = views.get(texture)
	if (made.has(dimension) === false) {
		made.set(dimension, texture.createView({ dimension }))
	}
	return made.get(dimension)
}

// the most bind groups a pipeline keeps: past it they are made again (textures and buffers let go)
const GROUPS_MOST = 1024

// the pipeline's bind groups for these images and buffers, the uniforms read from the pass's
// buffer at a dynamic offset (size bytes from it): made once, then kept
function bind_groups(made, size, images, buffers) {
	const counts = { texture: 0, storage: 0 }
	const resources = []
	const things = []
	const key = [uniforms.generation, size]
	for (const found of made.bindings) {
		const layout = binding_layout(found)
		let resource
		if (found.kind === "uniform") {
			resource = { buffer: uniforms.buffer, offset: 0, size }
		} else if (found.kind === "sampler" && found.type.startsWith("sampler_comparison")) {
			resource = comparison_sampler()
		} else if (found.kind === "sampler") {
			resource = found.depth_read ? nearest_sampler() : sampler_of(images.find((item) => (item?.sampling ?? 0) !== 0)?.sampling ?? 0)
		} else if (found.kind === "storage") {
			if (empty_buffer === undefined) {
				empty_buffer = filled_buffer(new Uint8Array(0), GPUBufferUsage.STORAGE, 256)
			}
			const bound = buffers[counts.storage]?.gpu_buffer ?? empty_buffer
			resource = { buffer: bound }
			key.push(number_of(bound))
			things.push(bound)
			counts.storage += 1
		} else {
			const { texture, dimension } = texture_of(images[counts.texture], layout)
			resource = view_of(texture, dimension)
			key.push(number_of(texture), dimension)
			things.push(texture)
			counts.texture += 1
		}
		resources.push({ found, resource })
	}
	const joined = key.join("/")
	if (made.groups.has(joined) === false) {
		if (made.groups.size >= GROUPS_MOST) {
			made.groups.clear()
		}
		const entries = made.layouts.map(() => [])
		for (const { found, resource } of resources) {
			entries[found.group].push({ binding: found.binding, resource })
		}
		made.groups.set(joined, entries.map((list, index) => device.createBindGroup({ layout: made.layouts[index], entries: list })))
		things.forEach((thing) => hold(thing, made.groups, joined))
	}
	return made.groups.get(joined)
}

// The uniforms of a pass's draws: one buffer, kept and grown (its generation counted, as the bind
// groups name it), and the bytes written into it once a pass
const UNIFORM_ALIGN = 256
// a uniform struct the shader's text does not tell the size of: its uniforms padded with zeros to this
const UNIFORM_LEAST = 4096
const uniforms = { buffer: undefined, size: 0, generation: 0, staging: new Uint8Array(0) }

function uniforms_room(size) {
	if (uniforms.size < size) {
		uniforms.buffer?.destroy()
		uniforms.size = Math.max(size, uniforms.size * 2, 65536)
		uniforms.buffer = device.createBuffer({ size: uniforms.size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST })
		uniforms.staging = new Uint8Array(uniforms.size)
		uniforms.generation += 1
	}
}

// the bytes a draw's uniforms are bound with: what it gave, at least its shader's struct
function binding_size(made, given) {
	return Math.max(Math.ceil(given.length / 16) * 16, made.uniform_size, 16)
}

// { vertices, count, uniforms, indices, instances, images, buffers } as gpu.h says
export function draw(drawn, made, options) {
	pass(drawn, [{ ...options, pipeline: made }], undefined)
}

// [{ pipeline, vertices, … }, …] in one pass, cleared first when clear is an array: the uniforms
// written into the pass's buffer first, then each draw encoded, what is set already not set again
export function pass(drawn, all_draws, clear_color) {
	const draws = all_draws.filter((options) => options.pipeline?.gpu_pipeline !== undefined)
	const given = draws.map((options) => options.uniforms === undefined ? new Uint8Array(0) : bytes_of(options.uniforms))
	const sizes = draws.map((options, index) => binding_size(options.pipeline, given[index]))
	const offsets = []
	let total = 0
	for (const size of sizes) {
		offsets.push(total)
		total += Math.ceil(size / UNIFORM_ALIGN) * UNIFORM_ALIGN
	}
	uniforms_room(total)
	const staging = uniforms.staging
	staging.fill(0, 0, total)
	given.forEach((bytes, index) => staging.set(bytes, offsets[index]))
	if (total > 0) {
		device.queue.writeBuffer(uniforms.buffer, 0, staging, 0, total)
	}
	const encoder = device.createCommandEncoder()
	const clearing = Array.isArray(clear_color) ? [clear_color[0] ?? 0, clear_color[1] ?? 0, clear_color[2] ?? 0, clear_color[3] ?? 1] : undefined
	const pass = pass_on(drawn, encoder, clearing)
	const set = { pipeline: undefined, vertices: undefined, indices: undefined, groups: [] }
	draws.forEach((options, index) => draw_onto(pass, options, sizes[index], offsets[index], set))
	pass.end()
	device.queue.submit([encoder.finish()])
}

// one draw onto a pass that is open, its uniforms at offset in the pass's buffer; set: what the
// draws before it set
function draw_onto(pass, options, size, offset, set) {
	const made = options.pipeline
	const count = Number(options.count ?? 0)
	const instances = Number(options.instances ?? 1)
	if (set.pipeline !== made.gpu_pipeline) {
		pass.setPipeline(made.gpu_pipeline)
		set.pipeline = made.gpu_pipeline
		set.groups = []
		if (made.stencil_reference !== undefined) {
			pass.setStencilReference(made.stencil_reference)
		}
	}
	const groups = bind_groups(made, size, options.images ?? [], options.buffers ?? [])
	for (let index = 0; index < groups.length; index += 1) {
		if (index === made.uniform_group) {
			pass.setBindGroup(index, groups[index], [offset])
			set.groups[index] = undefined
		} else if (set.groups[index] !== groups[index]) {
			pass.setBindGroup(index, groups[index])
			set.groups[index] = groups[index]
		}
	}
	if (options.vertices !== undefined && set.vertices !== options.vertices.gpu_buffer) {
		pass.setVertexBuffer(0, options.vertices.gpu_buffer)
		set.vertices = options.vertices.gpu_buffer
	}
	if (count >= 1 && instances >= 1) {
		if (options.indices !== undefined) {
			if (set.indices !== options.indices.gpu_buffer) {
				pass.setIndexBuffer(options.indices.gpu_buffer, "uint32")
				set.indices = options.indices.gpu_buffer
			}
			pass.drawIndexed(count, instances)
		} else {
			pass.draw(count, instances)
		}
	}
}

// its GPU buffer destroyed now, not when the browser collects the object; it may be closed twice
export function buffer_close(made) {
	destroy(made.gpu_buffer)
}

// an image_shaped picture's memory given back now
export function image_close(made) {
	destroy(made.gpu_texture)
}

// its textures destroyed and its WebGPU canvas let go; it may be closed twice
export function target_close(drawn) {
	[drawn.color, drawn.samples, drawn.depth].filter((one) => one !== undefined).forEach(destroy)
	if (drawn.canvas !== undefined) {
		drawn.canvas.context.unconfigure()
		drawn.canvas.element.width = 0
		drawn.canvas.element.height = 0
		drawn.canvas = undefined
	}
}

// A line of text as pixels a shader samples, as natively: { pixels (RGBA8 premultiplied), width,
// height, ascent } with a pixel of room round it, drawn by the page's 2D canvas
export function text(line, options) {
	const scale = options?.scale ?? 1
	const size = (options?.size ?? 16) * scale
	const font = `${options?.weight ?? 400} ${size}px ${options?.family ?? "system-ui, -apple-system, BlinkMacSystemFont, sans-serif"}`
	const measuring = new OffscreenCanvas(1, 1).getContext("2d")
	measuring.font = font
	const measured = measuring.measureText(line)
	const ascent = Math.ceil(measured.fontBoundingBoxAscent ?? size * 0.8)
	const descent = Math.ceil(measured.fontBoundingBoxDescent ?? size * 0.2)
	const width = Math.max(1, Math.ceil(measured.width) + 2)
	const height = Math.max(1, ascent + descent + 2)
	const painting = new OffscreenCanvas(width, height).getContext("2d")
	painting.font = font
	painting.fillStyle = options?.color ?? "#ffffff"
	painting.textBaseline = "alphabetic"
	painting.fillText(line, 1, ascent + 1)
	const pixels = new Uint8Array(painting.getImageData(0, 0, width, height).data.buffer)
	for (let at = 0; at < pixels.length; at += 4) {
		const alpha = pixels[at + 3] / 255
		pixels[at] = Math.round(pixels[at] * alpha)
		pixels[at + 1] = Math.round(pixels[at + 1] * alpha)
		pixels[at + 2] = Math.round(pixels[at + 2] * alpha)
	}
	return { pixels, width, height, ascent: ascent + 1 }
}
