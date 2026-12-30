// public/worker.js — the page's service worker. It keeps every file the game asked for on the device, so a street is loaded once: a file
// under assets/ or code/ is given from here as long as files.json (vite.config.js) says it is the same one, and fetched again once it
// changed; one that is no longer in the list is let go. The page and the list are asked of the site first, the kept ones given when it
// does not answer, so a drive that was driven through opens without a network too.
const CACHE = "great-ride"
const HOME = new URL("./", self.location.href).href
const KEPT = /^(assets|code)\//
let files

// asked of the site, kept, and the kept one when the site does not answer
async function from_site(request) {
	const cache = await caches.open(CACHE)
	let response
	try {
		response = await fetch(request)
		if (response.ok) {
			await cache.put(request.url, response.clone())
		} else {
			// what went wrong is not kept
		}
	} catch (error) {
		response = await cache.match(request.url)
		if (response === undefined) {
			throw error
		} else {
			// as it was last time
		}
	}
	return response
}

async function let_go_of_old(list) {
	const cache = await caches.open(CACHE)
	for (const { url } of await cache.keys()) {
		const [path, version] = url.slice(HOME.length).split("?")
		if (KEPT.test(path) && list[path] !== version) {
			await cache.delete(url)
		} else {
			// still the same
		}
	}
}

async function read_files() {
	let list = {}
	try {
		const response = await from_site(new Request(`${HOME}files.json`, { cache: "no-cache" }))
		list = response.ok ? await response.json() : {}
		if (Object.keys(list).length > 0) {
			await let_go_of_old(list)
		} else {
			// nothing is known
		}
	} catch (error) {
		console.log(`worker: no list of files: ${error.message}`)
	}
	return list
}

async function keep(cache, name, response) {
	try {
		await cache.put(name, response)
	} catch (error) {
		console.log(`worker: ${name} is not kept: ${error.message}`)
	}
}

// kept under its name and its version
async function from_device(event, path) {
	files = files ?? read_files()
	const version = (await files)[path]
	const name = `${HOME}${path}?${version}`
	const cache = await caches.open(CACHE)
	let response = version === undefined ? undefined : await cache.match(name)
	if (response === undefined) {
		response = await fetch(event.request)
		if (response.ok && version !== undefined) {
			event.waitUntil(keep(cache, name, response.clone()))
		} else {
			// not in the list: not kept
		}
	} else {
		// here already
	}
	return response
}

self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()))
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()))
self.addEventListener("fetch", (event) => {
	const { method, url, mode } = event.request
	const path = url.slice(HOME.length).split("?")[0]
	if (method !== "GET" || url.startsWith(HOME) === false || path.endsWith(".mp4")) {
		// not the game's; the landing page's film comes in pieces, which cannot be kept
	} else if (KEPT.test(path)) {
		event.respondWith(from_device(event, path))
	} else {
		// a page opened anew looks for what changed
		files = mode === "navigate" ? undefined : files
		event.respondWith(from_site(event.request))
	}
})
