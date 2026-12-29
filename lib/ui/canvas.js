// lib/ui/canvas.js — <canvas draw={fn}> in the browser (guide.md §7, as
// runtime/ui/canvas.c does it natively): fn(canvas, delta) runs in an animation
// frame where something it draws changed, else the canvas keeps its pixels
// (canvas-idle, 1114): the first frame; a ref or computed it read (it runs as a
// watcher's track, lib/ui/signal.js); its width, height, pixel ratio, CSS
// color or draw function changed; canvas.again() called (inside the draw: an
// animation's next frame; anywhere else: what it draws changed outside any ref);
// a picture it drew not ready yet. While none asks, no frame is asked
// for. It draws at once on the element's 2D context, in canvas
// coordinates (the width and height attributes), which the browser scales to
// the element's box. It has the screen's device pixels per coordinate, so a
// line is as sharp as natively on a Retina screen; a pixelated canvas keeps
// one pixel per coordinate.
import { watcher, track_run } from "lib/ui/signal.js"
import "lib/ui/canvas.css"

const states = new Map()
const frame_ends = []
let frame_asked = false
const sizes = new WeakMap()

// a canvas's size in canvas coordinates: its width and height attributes, 300 × 150 when not given
function canvas_size(dom) {
	let size = sizes.get(dom)
	if (size === undefined) {
		size = { width: 300, height: 150 }
		sizes.set(dom, size)
		dom.style.setProperty("--canvas-width", `${size.width}px`)
		dom.style.setProperty("--canvas-height", `${size.height}px`)
	}
	return size
}

// ui/dom.js: a canvas's width or height attribute was set; its pixels follow at the next frame
export function set_size(node, name, value) {
	const dom = node.dom
	const size = canvas_size(dom)
	size[name] = value === undefined || value === false ? (name === "width" ? 300 : 150) : Number(value)
	dom.style.setProperty(`--canvas-${name}`, `${size[name]}px`)
	dom[name] = size[name]
	// its pixels cleared: drawn again
	const state = states.get(node)
	if (state !== undefined) {
		draw_again(state)
	}
}

// lib/ui/dom.web.js: an element came into the page, maybe with a canvas due a draw that was out of it
export function inserted() {
	let waiting = false
	for (const state of states.values()) {
		waiting = waiting || (state.dirty && state.failed === false)
	}
	if (waiting) {
		ask_frame()
	}
}

// the canvas draws at the next frame
function draw_again(state) {
	state.dirty = true
	ask_frame()
}

// a pixel ratio's change (the window moved to another screen) comes with a resize
addEventListener("resize", () => {
	for (const state of states.values()) {
		draw_again(state)
	}
})

// fn runs after every frame's drawing (lib/ui/input.h forgets the presses there)
export function after_frame(run) {
	frame_ends.push(run)
}

function ask_frame() {
	if (frame_asked === false) {
		frame_asked = true
		requestAnimationFrame(frame)
	}
}

// ui/dom.js: the draw attribute of a canvas node was set (a function, or not)
export function set_draw(node, draw) {
	if (typeof draw === "function") {
		let state = states.get(node)
		if (state === undefined) {
			state = { node, draw, context: node.dom.getContext("2d"), started: performance.now(), last_time: 0, failed: false, object: undefined, scale: { x: 1, y: 1 }, current_color: "black", dirty: true, watcher: undefined, drawn_color: "" }
			state.object = canvas_object(state)
			state.watcher = watcher(() => draw_again(state))
			states.set(node, state)
		}
		state.draw = draw
		draw_again(state)
	} else {
		states.delete(node)
	}
}

function frame(now) {
	frame_asked = false
	for (const state of states.values()) {
		const here = state.node.dom.isConnected
		if (here && state.failed === false) {
			state.shown = true
			run_canvas(state, now)
		} else if (here === false && state.shown === true) {
			// its view is gone: its pixels are given back now, some ten megabytes on a phone
			states.delete(state.node)
			state.node.dom.width = 0
			state.node.dom.height = 0
		} else {
			// its view is not in yet: drawn once something comes in
		}
	}
	for (const run of frame_ends) {
		run()
	}
	let again = false
	for (const state of states.values()) {
		again = again || (state.dirty && state.failed === false && state.node.dom.isConnected)
	}
	if (again) {
		ask_frame()
	}
}

function run_canvas(state, now) {
	const dom = state.node.dom
	const context = state.context
	const object = state.object
	const size = canvas_size(dom)
	object.width = size.width
	object.height = size.height
	object.time = (now - state.started) / 1000
	object.pixel_ratio = devicePixelRatio
	const computed = getComputedStyle(dom)
	const pixelated = dom.hasAttribute("pixelated") || computed.imageRendering === "pixelated"
	state.current_color = computed.color
	dom.style.imageRendering = pixelated ? "pixelated" : ""
	let pixels = { width: size.width, height: size.height }
	if (pixelated === false) {
		pixels = { width: Math.max(1, Math.round(size.width * devicePixelRatio)), height: Math.max(1, Math.round(size.height * devicePixelRatio)) }
	} else {
		// one pixel per coordinate
	}
	const changed = state.dirty || dom.width !== pixels.width || dom.height !== pixels.height || state.drawn_color !== state.current_color
	if (changed) {
		state.dirty = false
		state.drawn_color = state.current_color
		draw_canvas(state, now, pixels, pixelated)
	} else {
		// nothing it draws changed: it keeps its pixels
	}
}

function draw_canvas(state, now, pixels, pixelated) {
	const dom = state.node.dom
	const context = state.context
	const object = state.object
	const size = canvas_size(dom)
	if (dom.width !== pixels.width || dom.height !== pixels.height) {
		dom.width = pixels.width
		dom.height = pixels.height
	} else {
		// already that many pixels
	}
	state.scale = { x: dom.width / Math.max(1, size.width), y: dom.height / Math.max(1, size.height) }
	// every frame starts empty, as the native canvas records each frame anew
	context.setTransform(1, 0, 0, 1, 0, 0)
	context.clearRect(0, 0, dom.width, dom.height)
	context.globalAlpha = 1
	context.imageSmoothingEnabled = pixelated === false
	state.camera = [1, 0, 0, 1, 0, 0]
	apply_camera(state)
	const delta = state.last_time > 0 ? (now - state.last_time) / 1000 : 1 / 60
	state.last_time = now
	try {
		track_run(state.watcher, () => state.draw(object, Math.min(delta, 0.25)))
	} catch (error) {
		console.error(`Uncaught ${error?.stack ?? error}\n(the canvas stops drawing)`)
		state.failed = true
	}
}

// ---------------------------------------------------------------------------
// The canvas object a draw function gets
// ---------------------------------------------------------------------------

function style_of(style, name) {
	return style !== undefined && typeof style === "object" ? style[name] : undefined
}

// a colour as a style gives it, currentColor (in any case) the canvas element's CSS color as natively
// (runtime/ui/canvas.c): a browser's 2D context paints it black
function painted(state, color) {
	return typeof color === "string" && color.toLowerCase() === "currentcolor" ? state.current_color : color
}

function number_of(style, name, fallback) {
	const value = style_of(style, name)
	return value === undefined ? fallback : Number(value)
}

// draw() inside the canvas's camera, turned by angle about (x, y)
function turned(state, angle, x, y, draw) {
	const context = state.context
	context.save()
	if (angle !== 0) {
		context.translate(x, y)
		context.rotate(angle)
		context.translate(-x, -y)
	}
	draw(context)
	context.restore()
}

// a rounded rectangle's path; a stroke is a border inside the box, as natively
function rounded(context, x, y, width, height, radius) {
	context.beginPath()
	context.roundRect(x, y, width, height, Math.max(0, Math.min(radius, width / 2, height / 2)))
}

function draw_rect(state, x, y, width, height, radius, style) {
	let fill = style_of(style, "fill")
	const stroke = style_of(style, "stroke")
	if (fill === undefined && stroke === undefined && typeof style === "string") {
		fill = style
	}
	const line_width = number_of(style, "line_width", 1)
	function paint(context) {
		context.globalAlpha = number_of(style, "opacity", 1)
		if (fill !== undefined) {
			context.fillStyle = painted(state, fill)
			rounded(context, x, y, width, height, radius)
			context.fill()
		}
		if (stroke !== undefined) {
			context.strokeStyle = painted(state, stroke)
			context.lineWidth = line_width
			rounded(context, x + line_width / 2, y + line_width / 2, width - line_width, height - line_width, radius - line_width / 2)
			context.stroke()
		}
	}
	turned(state, number_of(style, "rotation", 0), x + width / 2, y + height / 2, paint)
}

function line_color(style) {
	return style_of(style, "stroke") ?? style_of(style, "color") ?? (typeof style === "string" ? style : undefined)
}

function draw_lines(state, points, close, style) {
	const color = line_color(style)
	if (color !== undefined && points.length >= 2) {
		const context = state.context
		context.save()
		context.globalAlpha = number_of(style, "opacity", 1)
		context.strokeStyle = painted(state, color)
		context.lineWidth = number_of(style, "line_width", 1)
		context.lineCap = style_of(style, "cap") === "round" ? "round" : "butt"
		context.lineJoin = "round"
		context.beginPath()
		context.moveTo(points[0].x, points[0].y)
		for (const point of points.slice(1)) {
			context.lineTo(point.x, point.y)
		}
		if (close && points.length > 2) {
			context.closePath()
		}
		context.stroke()
		context.restore()
	}
}

// [x0, y0, x1, y1 …] or [{ x, y } …]
function read_points(points) {
	const result = []
	if (Array.isArray(points) && typeof points[0] === "number") {
		for (let index = 0; index + 1 < points.length; index += 2) {
			result.push({ x: points[index], y: points[index + 1] })
		}
	} else if (Array.isArray(points)) {
		for (const point of points) {
			result.push({ x: point.x ?? 0, y: point.y ?? 0 })
		}
	}
	return result
}

// an image a texture holds, drawable now (an <img> still loading is not)
export function drawable(image) {
	let ready = image !== undefined && image !== null
	if (ready && image instanceof HTMLImageElement) {
		ready = image.complete && image.naturalWidth > 0
	}
	if (ready && image instanceof HTMLVideoElement) {
		ready = image.readyState >= 2
	}
	return ready
}

function draw_textured(state, image, source, options, fallback_width, fallback_height) {
	if (drawable(image)) {
		const x = number_of(options, "x", 0)
		const y = number_of(options, "y", 0)
		const width = number_of(options, "width", fallback_width)
		const height = number_of(options, "height", fallback_height)
		const flip_x = Boolean(style_of(options, "flip_x"))
		const flip_y = Boolean(style_of(options, "flip_y"))
		function paint(context) {
			context.globalAlpha = number_of(options, "opacity", 1)
			context.translate(x + (flip_x ? width : 0), y + (flip_y ? height : 0))
			context.scale(flip_x ? -1 : 1, flip_y ? -1 : 1)
			const radius = number_of(options, "radius", 0)
			if (radius > 0) {
				context.beginPath()
				context.roundRect(0, 0, width, height, radius)
				context.clip()
			} else {
				// square corners
			}
			context.drawImage(image, source.x, source.y, source.width, source.height, 0, 0, width, height)
		}
		turned(state, number_of(options, "rotation", 0), x + width / 2, y + height / 2, paint)
	} else if (still_coming(image)) {
		// drawn once it has come
		state.dirty = true
	}
}

// an image that will be drawable: an <img> still loading (a broken one never is), a video not at a frame yet
function still_coming(image) {
	let coming = false
	if (image instanceof HTMLImageElement) {
		coming = image.complete === false
	} else if (image instanceof HTMLVideoElement) {
		coming = image.readyState < 2
	}
	return coming
}

function draw_sprite(state, atlas, name, options) {
	const cell = atlas.frames[name]
	if (cell === undefined) {
		throw new Error(`no sprite '${name}' in the atlas`)
	}
	draw_textured(state, atlas.image, cell, options, cell.width, cell.height)
}

function draw_text(state, string, x, y, style) {
	const context = state.context
	const size = number_of(style, "size", 13)
	const weight = number_of(style, "weight", 400)
	const italic = style_of(style, "italic") ? "italic " : ""
	const family = style_of(style, "font") ?? "-apple-system, BlinkMacSystemFont, \"Segoe UI\", sans-serif"
	function paint(context) {
		// turned over left to right about x, as a mirror shows it
		if (style_of(style, "flip_x")) {
			context.translate(x * 2, 0)
			context.scale(-1, 1)
		}
		context.globalAlpha = number_of(style, "opacity", 1)
		context.font = `${italic}${weight} ${size}px ${family}`
		context.fillStyle = painted(state, style_of(style, "fill") ?? style_of(style, "color") ?? "white")
		context.textAlign = style_of(style, "align") ?? "left"
		context.textBaseline = style_of(style, "baseline") ?? "alphabetic"
		context.fillText(String(string), x, y)
	}
	turned(state, number_of(style, "rotation", 0), x, y, paint)
}

// the paths a list of numbers makes, made at its first draw and kept while it lives: the same
// numbers are drawn again each frame under another camera (a drawing zoomed), so the browser's
// paths are made once
const prepared_paths = new WeakMap()

// lines(numbers, style): x1, y1, x2, y2, width a line; a path for each width, made once
function line_paths(numbers) {
	let paths = prepared_paths.get(numbers)
	if (paths === undefined) {
		const by_width = new Map()
		for (let index = 0; index + 5 <= numbers.length; index += 5) {
			const width = numbers[index + 4]
			if (by_width.has(width) === false) {
				by_width.set(width, new Path2D())
			}
			const path = by_width.get(width)
			path.moveTo(numbers[index], numbers[index + 1])
			path.lineTo(numbers[index + 2], numbers[index + 3])
		}
		paths = [...by_width.entries()]
		prepared_paths.set(numbers, paths)
	}
	return paths
}

function draw_line_list(state, numbers, style) {
	const color = line_color(style)
	if (color !== undefined && numbers.length >= 5) {
		const context = state.context
		context.save()
		context.globalAlpha = number_of(style, "opacity", 1)
		context.strokeStyle = painted(state, color)
		context.lineCap = style_of(style, "cap") === "round" ? "round" : "butt"
		context.lineJoin = "round"
		for (const [width, path] of line_paths(numbers)) {
			context.lineWidth = width
			context.stroke(path)
		}
		context.restore()
	}
}

// triangles(numbers, style): x, y three times a triangle, filled as one path made once (triangles
// turning the same way show no seam between them). Each triangle goes back to its first corner by a
// line, not by closePath: Chrome's Path2D takes longer for each closePath the longer the path is, so a
// 9 MB board's first frame took 68 s (1211-4); a fill closes each piece by itself
function triangle_path(numbers) {
	let path = prepared_paths.get(numbers)
	if (path === undefined) {
		path = new Path2D()
		for (let index = 0; index + 6 <= numbers.length; index += 6) {
			path.moveTo(numbers[index], numbers[index + 1])
			path.lineTo(numbers[index + 2], numbers[index + 3])
			path.lineTo(numbers[index + 4], numbers[index + 5])
			path.lineTo(numbers[index], numbers[index + 1])
		}
		prepared_paths.set(numbers, path)
	}
	return path
}

function draw_triangle_list(state, numbers, style) {
	const fill = style_of(style, "fill")
	if (fill !== undefined && numbers.length >= 6) {
		const context = state.context
		context.save()
		context.globalAlpha = number_of(style, "opacity", 1)
		context.fillStyle = painted(state, fill)
		context.fill(triangle_path(numbers))
		context.restore()
	}
}

// the camera in canvas coordinates, then canvas coordinates to pixels
function apply_camera(state) {
	const camera = state.camera
	const scale = state.scale
	state.context.setTransform(camera[0] * scale.x, camera[1] * scale.y, camera[2] * scale.x, camera[3] * scale.y, camera[4] * scale.x, camera[5] * scale.y)
}

function canvas_object(state) {
	const object = { width: 0, height: 0, time: 0, pixel_ratio: 1 }
	object.clear = function clear(color) {
		const context = state.context
		context.save()
		context.setTransform(1, 0, 0, 1, 0, 0)
		context.clearRect(0, 0, context.canvas.width, context.canvas.height)
		if (typeof color === "string") {
			context.fillStyle = painted(state, color)
			context.fillRect(0, 0, context.canvas.width, context.canvas.height)
		}
		context.restore()
	}
	object.rect = function rect(x, y, width, height, style) {
		draw_rect(state, x, y, width, height, number_of(style, "radius", 0), style)
	}
	object.circle = function circle(x, y, radius, style) {
		draw_rect(state, x - radius, y - radius, radius * 2, radius * 2, radius, style)
	}
	object.line = function line(x1, y1, x2, y2, style) {
		draw_lines(state, [{ x: x1, y: y1 }, { x: x2, y: y2 }], false, style)
	}
	// fill: the polygon (natively a triangle fan, so a convex shape)
	object.path = function path(points, style) {
		const corners = read_points(points)
		const fill = style_of(style, "fill")
		if (fill !== undefined && corners.length > 2) {
			const context = state.context
			context.save()
			context.globalAlpha = number_of(style, "opacity", 1)
			context.fillStyle = painted(state, fill)
			context.beginPath()
			context.moveTo(corners[0].x, corners[0].y)
			for (const corner of corners.slice(1)) {
				context.lineTo(corner.x, corner.y)
			}
			context.closePath()
			context.fill()
			context.restore()
		}
		if (style_of(style, "stroke") !== undefined) {
			draw_lines(state, corners, Boolean(style_of(style, "close")), style)
		}
	}
	object.lines = function lines(numbers, style) {
		draw_line_list(state, numbers, style)
	}
	object.triangles = function triangles(numbers, style) {
		draw_triangle_list(state, numbers, style)
	}
	object.text = function text(string, x, y, style) {
		draw_text(state, string, x, y, style)
	}
	// fit "cover": the texture's middle filling the box, its ratio kept; radius rounds its corners
	object.image = function image(texture, options) {
		let source = { x: 0, y: 0, width: texture.width, height: texture.height }
		const width = number_of(options, "width", texture.width)
		const height = number_of(options, "height", texture.height)
		if (style_of(options, "fit") === "cover" && width > 0 && height > 0 && texture.width > 0 && texture.height > 0) {
			const scale = Math.max(width / texture.width, height / texture.height)
			source = { x: (texture.width - width / scale) / 2, y: (texture.height - height / scale) / 2, width: width / scale, height: height / scale }
		} else {
			// the whole texture
		}
		draw_textured(state, texture.image, source, options, texture.width, texture.height)
	}
	object.sprite = function sprite(atlas, name, options) {
		draw_sprite(state, atlas, name, options)
	}
	// only the tiles in view: the canvas rect through the inverse camera
	object.tiles = function tiles(atlas, list, options) {
		const origin_x = number_of(options, "x", 0)
		const origin_y = number_of(options, "y", 0)
		const size = number_of(options, "size", 64)
		const camera = state.camera
		const left = -camera[4] / camera[0]
		const top = -camera[5] / camera[3]
		const right = left + object.width / camera[0]
		const bottom = top + object.height / camera[3]
		for (const tile of list) {
			const x = origin_x + (tile.col ?? 0) * size
			const y = origin_y + (tile.row ?? 0) * size
			if (x + size >= left && x <= right && y + size >= top && y <= bottom) {
				draw_sprite(state, atlas, tile.sprite, { x, y, width: size, height: size })
			}
		}
	}
	object.camera = function camera(options) {
		const zoom = number_of(options, "zoom", 1)
		state.camera = [zoom, 0, 0, zoom, -number_of(options, "x", 0) * zoom, -number_of(options, "y", 0) * zoom]
		apply_camera(state)
	}
	// drawn at the next frame: inside the draw an animation's next frame, anywhere else what it draws
	// changed outside any ref
	object.again = function again() {
		draw_again(state)
	}
	// what the desktop's canvas could not draw for want of memory; the browser's draws everything
	object.left_out = () => 0
	return object
}

// a texture as WebGPU samples it: gpu.js's own, or load_texture's picture copied once it has
// loaded; a video's picture is copied again at every draw, into a texture of the video's own size
export function gpu_texture_of(device, texture) {
	const image = texture.image
	if (image instanceof HTMLVideoElement && drawable(image)) {
		const width = image.videoWidth
		const height = image.videoHeight
		if (texture.gpu_texture === undefined || texture.gpu_texture.width !== width || texture.gpu_texture.height !== height) {
			texture.gpu_texture?.destroy()
			texture.gpu_texture = device.createTexture({ size: [width, height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT })
		} else {
			// the same size: copied over
		}
		device.queue.copyExternalImageToTexture({ source: image }, { texture: texture.gpu_texture, premultipliedAlpha: true }, [width, height])
	} else if (texture.gpu_texture === undefined && image instanceof HTMLImageElement) {
		// a picture: made once it is decoded (load_texture's mark_decoded), white until then
		if (drawable(image) && texture.decoded !== false) {
			texture.gpu_texture = device.createTexture({ size: [texture.width, texture.height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST })
			device.queue.writeTexture({ texture: texture.gpu_texture }, pixels_of(image, texture.width, texture.height), { bytesPerRow: texture.width * 4 }, [texture.width, texture.height])
		} else {
			// decoding meanwhile
		}
	} else if (texture.gpu_texture === undefined && drawable(image)) {
		texture.gpu_texture = device.createTexture({ size: [texture.width, texture.height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT })
		device.queue.copyExternalImageToTexture({ source: texture.image }, { texture: texture.gpu_texture, premultipliedAlpha: true }, [texture.width, texture.height])
	}
	return texture.gpu_texture
}

// a decoded image's pixels, premultiplied as the copy from an image made them: written into its
// texture by the queue, not copied from the image: on the iPhone's WebKit a texture copied from an
// image element read its colours wrong (1109-9, Rock12: 200 100 50 as 200 100 100), pixels
// written are what was drawn
function pixels_of(image, width, height) {
	const painting = document.createElement("canvas")
	painting.width = width
	painting.height = height
	const context = painting.getContext("2d", { willReadFrequently: true })
	context.drawImage(image, 0, 0, width, height)
	const pixels = context.getImageData(0, 0, width, height).data
	painting.width = 0
	painting.height = 0
	for (let at = 0; at < pixels.length; at += 4) {
		const alpha = pixels[at + 3]
		if (alpha < 255) {
			pixels[at] = Math.round(pixels[at] * alpha / 255)
			pixels[at + 1] = Math.round(pixels[at + 1] * alpha / 255)
			pixels[at + 2] = Math.round(pixels[at + 2] * alpha / 255)
		} else {
			// opaque: as it is
		}
	}
	return pixels
}
