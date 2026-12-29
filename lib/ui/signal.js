// lib/ui/signal.web.js — lib/ui/ui.js's reactive core in the browser,
// behaving as runtime/ui/reactive.c does: a write marks the computeds below it
// dirty and queues the effects, which run in one microtask, in order; a
// computed runs only when read and only when something it read changed; a
// write of the same value does nothing (NaN is the same as NaN).
//
// The graph is alien-signals' shape (push dirty, pull values), kept leak-free
// the Preact / TC39 way:
//   - a Link joins a source (ref, computed) and a target (computed, effect).
//     A target keeps its links in read order; a run that reads the same sources
//     in the same order reuses them in place (no allocation, and the target
//     keeps its place among the source's subscribers, so effects wake in the
//     order they first subscribed).
//   - only watched targets are subscribed: an effect until disposed, a
//     computed while something subscribed reads it. A computed nothing watches
//     is not in any source's list, so a source never keeps it alive; it
//     answers from its cache when no source it read changed version since
//     (checked without running a getter, once per write: epoch).
//   - no cut-off: a computed recomputed to the same value still wakes what
//     reads it, as natively.

let observer             // the computed or effect running now: what a read links to
let collecting           // the scope (an array) collecting new effects and on_dispose functions
let last_stamp = 0       // each run gets a new stamp: a source read twice in one run links once
let epoch = 0            // counts writes: a computed checked in this epoch is current
let queue = []
let flush_queued = false

class Link {
	constructor(source, target) {
		this.source = source
		this.target = target
		this.version = source.version
		this.stamp = target.stamp
		this.subscribed = false
		this.previous = undefined   // the source's subscribers, a doubly linked list
		this.next = undefined
	}
}

// What every source has: its version and its subscribers.
function init_source(source) {
	source.version = 0
	source.first = undefined
	source.last = undefined
	source.read_stamp = 0
}

// What every target has: its links in read order, and the run in progress.
function init_target(target) {
	target.sources = []
	target.stamp = 0
	target.position = 0
	target.diverged = undefined
	target.running = false
}

class Ref {
	constructor(initial) {
		init_source(this)
		this.current = initial
		this.is_computed = false
	}

	get value() {
		if (observer !== undefined) {
			track(this, observer)
		}
		return this.current
	}

	set value(next) {
		if (same(this.current, next) === false) {
			this.current = next
			this.version += 1
			epoch += 1
			notify(this)
		}
	}

	toString() {
		return String(this.value)
	}
}

class Computed {
	constructor(getter) {
		init_source(this)
		init_target(this)
		this.getter = getter
		this.current = undefined
		this.dirty = true
		this.failed = false
		this.checked_epoch = -1
		this.is_computed = true
	}

	get value() {
		if (this.running) {
			throw new Error("a computed reads itself")
		} else if (is_current(this) === false) {
			// followed even when its getter throws, to hear of the change that mends it
			try {
				recompute(this)
			} finally {
				if (observer !== undefined) {
					track(this, observer)
				}
			}
		} else if (observer !== undefined) {
			track(this, observer)
		}
		return this.current
	}

	set value(next) {
		throw new TypeError("a computed is read-only")
	}

	toString() {
		return String(this.value)
	}
}

class Effect {
	constructor(run) {
		init_target(this)
		this.run = run
		this.scheduled = false
		this.disposed = false
		this.is_computed = false
	}
}

// natively a Value: the same bits, or numbers ==, or strings equal
function same(old, next) {
	return old === next || (old !== old && next !== next)
}

function is_watched(target) {
	let watched
	if (target.is_computed) {
		watched = target.first !== undefined
	} else {
		watched = target.disposed === false
	}
	return watched
}

// ---------------------------------------------------------------------------
// Subscribing: a computed's first subscriber subscribes it to its own sources,
// its last one leaving lets go of them.
// ---------------------------------------------------------------------------

function subscribe(link) {
	if (link.subscribed === false) {
		const source = link.source
		const was_watched = source.first !== undefined
		link.subscribed = true
		link.previous = source.last
		link.next = undefined
		if (source.last !== undefined) {
			source.last.next = link
		} else {
			source.first = link
		}
		source.last = link
		if (source.is_computed && was_watched === false) {
			for (const inner of source.sources) {
				subscribe(inner)
			}
		}
	}
}

function unsubscribe(link) {
	if (link.subscribed) {
		const source = link.source
		link.subscribed = false
		if (link.previous !== undefined) {
			link.previous.next = link.next
		} else {
			source.first = link.next
		}
		if (link.next !== undefined) {
			link.next.previous = link.previous
		} else {
			source.last = link.previous
		}
		link.previous = undefined
		link.next = undefined
		if (source.is_computed && source.first === undefined) {
			// nothing watches it now: current by its versions from here on
			source.checked_epoch = -1
			for (const inner of source.sources) {
				unsubscribe(inner)
			}
		}
	}
}

// ---------------------------------------------------------------------------
// Tracking: a run reads sources; links read in the same place are reused.
// ---------------------------------------------------------------------------

function start_run(target) {
	const previous = observer
	last_stamp += 1
	target.stamp = last_stamp
	target.position = 0
	target.diverged = undefined
	target.running = true
	observer = target
	return previous
}

// Links the run did not read again are let go of.
function end_run(target, previous) {
	observer = previous
	target.running = false
	if (target.diverged !== undefined) {
		for (const link of target.sources) {
			if (link.stamp !== target.stamp) {
				unsubscribe(link)
			}
		}
		target.sources = target.diverged
		target.diverged = undefined
	} else {
		if (target.position < target.sources.length) {
			for (let index = target.position; index < target.sources.length; index++) {
				unsubscribe(target.sources[index])
			}
			target.sources.length = target.position
		}
	}
}

// source was read in this run already: its read stamp is this run's, unless a
// run nested inside this one read it since (a larger stamp: track looks here)
function read_in_run(source, target) {
	const links = target.diverged ?? target.sources
	const count = target.diverged !== undefined ? links.length : target.position
	let found = false
	let index = 0
	while (index < count && found === false) {
		found = links[index].source === source
		index += 1
	}
	return found
}

function track(source, target) {
	if (source.read_stamp !== target.stamp && (source.read_stamp < target.stamp || read_in_run(source, target) === false)) {
		source.read_stamp = target.stamp
		const old = target.sources[target.position]
		if (target.diverged === undefined && old !== undefined && old.source === source) {
			old.version = source.version
			old.stamp = target.stamp
		} else {
			const link = new Link(source, target)
			if (target.diverged === undefined && old === undefined) {
				// past the last link of the previous run: nothing to keep apart
				target.sources.push(link)
			} else {
				if (target.diverged === undefined) {
					target.diverged = target.sources.slice(0, target.position)
				}
				target.diverged.push(link)
			}
			if (is_watched(target)) {
				subscribe(link)
			}
		}
		target.position += 1
	}
}

// ---------------------------------------------------------------------------
// Push: a write marks the computeds below dirty and queues the effects.
// ---------------------------------------------------------------------------

function notify(source) {
	let link = source.first
	while (link !== undefined) {
		const target = link.target
		// a running target listens only to what it has read in this run, as
		// natively (it let go of everything when it started)
		const listening = target.running === false || link.stamp === target.stamp
		if (listening && target.is_computed) {
			// failed: its getter threw, so its readers have not been told since
			if (target.dirty === false || target.failed) {
				target.failed = false
				target.dirty = true
				notify(target)
			}
		} else if (listening) {
			schedule(target)
		}
		link = link.next
	}
}

function schedule(effect) {
	if (effect.scheduled === false && effect.disposed === false) {
		effect.scheduled = true
		queue.push(effect)
		if (flush_queued === false) {
			flush_queued = true
			queueMicrotask(flush)
		}
	}
}

function flush() {
	flush_queued = false
	let index = 0
	while (index < queue.length) {
		if (index > 100000) {
			for (const left of queue) {
				left.scheduled = false
			}
			queue = []
			throw new Error("effects keep scheduling each other (more than 100000 runs)")
		}
		const effect = queue[index]
		effect.scheduled = false
		run_guarded(effect)
		index += 1
	}
	queue = []
}

// an effect that throws is reported and the rest still run: one broken view
// must not stop the others from updating
function run_guarded(effect) {
	try {
		run_effect(effect)
	} catch (error) {
		console.error("Uncaught", error)
	}
}

function run_effect(effect) {
	if (effect.disposed === false) {
		const previous = start_run(effect)
		try {
			effect.run()
		} finally {
			end_run(effect, previous)
		}
	}
}

// ---------------------------------------------------------------------------
// Pull: a computed is current when nothing it read changed.
// ---------------------------------------------------------------------------

// A watched computed is told by its sources (dirty); one nothing watches
// compares the versions its links saw, computeds below first: one that will
// run again makes this one run again too (no cut-off).
function is_current(computed) {
	let current = computed.dirty === false
	if (current && computed.first === undefined && computed.checked_epoch !== epoch) {
		let index = 0
		while (index < computed.sources.length && current) {
			const link = computed.sources[index]
			const source = link.source
			current = (source.is_computed === false || is_current(source)) && source.version === link.version
			index += 1
		}
		if (current) {
			computed.checked_epoch = epoch
		} else {
			computed.dirty = true
		}
	}
	return current
}

function recompute(computed) {
	const previous = start_run(computed)
	computed.failed = true
	try {
		computed.current = computed.getter()
		computed.failed = false
		computed.dirty = false
		computed.version += 1
		computed.checked_epoch = epoch
	} finally {
		end_run(computed, previous)
	}
}

// ---------------------------------------------------------------------------
// lib/ui/ui.js's reactive API (guide.md §4.2)
// ---------------------------------------------------------------------------

export function ref(initial) {
	return new Ref(initial)
}

export function computed(getter) {
	return new Computed(getter)
}

// Runs at once, then again (in a microtask) after what it read changes.
export function effect(run) {
	const result = new Effect(run)
	if (collecting !== undefined) {
		collecting.push(result)
	}
	run_effect(result)
	return result
}

// A watcher (a canvas's draw, lib/ui/canvas.web.js), as runtime/ui/reactive.c's: an effect not run
// when made, whose on_change runs in a microtask after a ref or computed read during its last
// track_run() changed; each track_run reads anew, what it read before and not again let go of
export function watcher(on_change) {
	return new Effect(on_change)
}

export function track_run(target, run) {
	const previous = start_run(target)
	try {
		return run()
	} finally {
		end_run(target, previous)
	}
}

export function untrack(run) {
	const previous = observer
	observer = undefined
	try {
		return run()
	} finally {
		observer = previous
	}
}

export function is_ref(value) {
	return value instanceof Ref || value instanceof Computed
}

// Effects already wait for the next microtask, so a batch is just the call.
export function batch(write) {
	return write()
}

// callback(current, previous) after source changes; not on the first run.
export function watch(source, callback) {
	let previous = untrack(() => source.value)
	let first = true
	return effect(() => {
		const current = source.value
		if (first) {
			first = false
		} else {
			const old = previous
			previous = current
			untrack(() => callback(current, old))
		}
	})
}

// Run function collecting the effects it creates: returns [result, scope].
// Reads inside still track the current observer.
export function scope(run) {
	const previous = collecting
	const created = []
	collecting = created
	let result
	try {
		result = run()
	} finally {
		collecting = previous
	}
	if (previous !== undefined) {
		previous.push(created)
	}
	return [result, created]
}

// run when the scope being built now is disposed; outside any scope never
export function on_dispose(run) {
	if (collecting !== undefined) {
		collecting.push(run)
	}
}

// Stop an effect, or every effect of a scope (and run its on_dispose functions).
export function dispose(target) {
	if (target instanceof Effect) {
		target.disposed = true
		for (const link of target.sources) {
			unsubscribe(link)
		}
		for (const link of target.diverged ?? []) {
			unsubscribe(link)
		}
	} else if (typeof target === "function") {
		target()
	} else if (Array.isArray(target)) {
		for (const item of target) {
			dispose(item)
		}
		// emptied: a scope disposed again (by its owner and by its parent) runs nothing twice
		target.length = 0
	}
}

// the queued effects run now (benchmarks and tests; the app never needs it)
export function flush_effects() {
	flush()
}
