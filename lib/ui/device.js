// lib/ui/device.js — the page's one WebGPU device, for lib/ui/gpu.js. Asked for once; undefined where the browser has no WebGPU.
let asked

export function request_device() {
	asked ??= ask()
	return asked
}

async function ask() {
	const adapter = await navigator.gpu?.requestAdapter() ?? undefined
	let device
	if (adapter !== undefined) {
		// a target with a stencil keeps its depth of 32-bit floats where the adapter can (gpu.js)
		const features = adapter.features.has("depth32float-stencil8") ? ["depth32float-stencil8"] : []
		const limits = { maxBufferSize: adapter.limits.maxBufferSize, maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize }
		device = await adapter.requestDevice({ requiredFeatures: features, requiredLimits: limits })
		device.addEventListener("uncapturederror", (event) => console.error(`WebGPU: ${event.error.message}`))
	} else {
		// none here
	}
	return device
}
