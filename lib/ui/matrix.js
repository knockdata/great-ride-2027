// lib/ui/gpu.js — the matrices a 3D scene needs, beside gpu.h's buffers, targets,
// images and pipelines. A matrix is a Float32Array of 16 numbers, column by
// column, as Metal reads a float4x4; the camera looks down its -z axis.

// left × right: right applied first
export function multiply(left, right) {
	const result = new Float32Array(16)
	for (let column = 0; column < 4; column += 1) {
		for (let row = 0; row < 4; row += 1) {
			let sum = 0
			for (let step = 0; step < 4; step += 1) {
				sum += left[step * 4 + row] * right[column * 4 + step]
			}
			result[column * 4 + row] = sum
		}
	}
	return result
}

export function identity() {
	return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
}

export function translation(x, y, z) {
	return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1])
}

export function scaling(x, y, z) {
	return new Float32Array([x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1])
}

export function rotation_x(angle) {
	const cosine = Math.cos(angle)
	const sine = Math.sin(angle)
	return new Float32Array([1, 0, 0, 0, 0, cosine, sine, 0, 0, -sine, cosine, 0, 0, 0, 0, 1])
}

export function rotation_y(angle) {
	const cosine = Math.cos(angle)
	const sine = Math.sin(angle)
	return new Float32Array([cosine, 0, -sine, 0, 0, 1, 0, 0, sine, 0, cosine, 0, 0, 0, 0, 1])
}

export function rotation_z(angle) {
	const cosine = Math.cos(angle)
	const sine = Math.sin(angle)
	return new Float32Array([cosine, sine, 0, 0, -sine, cosine, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
}

// field is the vertical angle of view in radians; depth maps to 0 (near) … 1 (far)
export function perspective(field, aspect, near, far) {
	const focal = 1 / Math.tan(field / 2)
	return new Float32Array([focal / aspect, 0, 0, 0, 0, focal, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (near * far) / (near - far), 0])
}

export function normalized(vector) {
	const length = Math.hypot(vector[0], vector[1], vector[2])
	return [vector[0] / length, vector[1] / length, vector[2] / length]
}

function cross(left, right) {
	return [left[1] * right[2] - left[2] * right[1], left[2] * right[0] - left[0] * right[2], left[0] * right[1] - left[1] * right[0]]
}

function dot(left, right) {
	return left[0] * right[0] + left[1] * right[1] + left[2] * right[2]
}

// the view from eye towards center, up pointing up ([x, y, z] each)
export function look_at(eye, center, up) {
	const backward = normalized([eye[0] - center[0], eye[1] - center[1], eye[2] - center[2]])
	const right = normalized(cross(up, backward))
	const above = cross(backward, right)
	return new Float32Array([
		right[0], above[0], backward[0], 0,
		right[1], above[1], backward[1], 0,
		right[2], above[2], backward[2], 0,
		-dot(right, eye), -dot(above, eye), -dot(backward, eye), 1,
	])
}

// { eye, center, up, field, aspect, near, far } → projection × view, what a
// vertex shader multiplies a world position by
export function camera(options) {
	const view = look_at(options.eye, options.center ?? [0, 0, 0], options.up ?? [0, 1, 0])
	const projection = perspective(options.field ?? 0.9, options.aspect ?? 1, options.near ?? 0.1, options.far ?? 100)
	return multiply(projection, view)
}
