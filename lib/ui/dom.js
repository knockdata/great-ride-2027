// lib/ui/dom.web.js — lib/ui/ui.h's element tree on the DOM: a node is
// a JS object over a DOM element with the fields of guide.md §4.6
// ($log.scroll_y, $log.width, on_resize …), as natively, so app code reads the
// same both ways; components.js builds them from JSX.

import { set_draw, set_size, inserted } from "lib/ui/canvas.js"
import { page_zoom, page_box } from "lib/ui/zoom.js"

const node_of = new WeakMap()

// A region (For, Show, a reactive child) has no box of its own, as natively: it
// is a range of the parent's DOM between two anchors, its start (node.dom) and
// its end (node.end), so CSS sees its children as the parent's own (> and +
// selectors, :first-child). Made before it has a parent, the range waits in a
// fragment of its own; it moves and goes as a whole. An anchor is an empty
// text (no box, not shown by DevTools).
const region_of_end = new WeakMap()
const anchors = new WeakSet()

function is_region(node) {
	return node.tag_name === "#region"
}

// The DOM nodes a node stands for: itself, or a region's range, anchors included.
function dom_nodes(node) {
	let nodes = [node.dom]
	if (is_region(node)) {
		nodes = []
		let cursor = node.dom
		while (cursor !== node.end) {
			nodes.push(cursor)
			cursor = cursor.nextSibling
		}
		nodes.push(node.end)
	}
	return nodes
}

// What is between a region's anchors.
function region_content(node) {
	const nodes = dom_nodes(node)
	return nodes.slice(1, nodes.length - 1)
}

// The DOM node a node's children go into (a region's: its parent's, or its
// fragment), and the one they go before (a region's end, else null: at the end).
function container_of(node) {
	return is_region(node) ? node.dom.parentNode : node.dom
}

function end_of(node) {
	return is_region(node) ? node.end : null
}

// One DOM node to insert: an element or text, or a fragment holding a region's range.
function to_insert(node) {
	let dom = node.dom
	if (is_region(node)) {
		dom = document.createDocumentFragment()
		dom.append(...dom_nodes(node))
	}
	return dom
}

// Out of the tree; a region's range goes back to a fragment of its own.
function detach(node) {
	if (is_region(node)) {
		to_insert(node)
	} else {
		node.dom.remove()
	}
}

// The box a node takes, in the page's pixels (zoom.web.js): a region's is the one around its children.
function box_of(node) {
	let box
	if (is_region(node)) {
		const range = document.createRange()
		range.setStartAfter(node.dom)
		range.setEndBefore(node.end)
		box = range.getBoundingClientRect()
	} else {
		box = node.dom.getBoundingClientRect()
	}
	return page_box(box)
}

// The node a DOM node is in: the innermost region whose range holds it, else its parent element.
function parent_of(dom) {
	let parent
	let depth = 0
	let cursor = dom.previousSibling
	while (cursor !== null && parent === undefined) {
		const started = node_of.get(cursor)
		if (region_of_end.has(cursor)) {
			depth += 1
		} else if (started !== undefined && is_region(started)) {
			if (depth === 0) {
				parent = started
			} else {
				depth -= 1
			}
		}
		cursor = cursor.previousSibling
	}
	if (parent === undefined) {
		parent = node_from(dom.parentNode)
	}
	return parent
}

// A node's children: the DOM nodes in it, a region among them as one.
function children_of(node) {
	const children = []
	const end = end_of(node)
	let cursor = is_region(node) ? node.dom.nextSibling : node.dom.firstChild
	while (cursor !== end) {
		const child = node_from(cursor)
		if (child !== undefined) {
			children.push(child)
		}
		cursor = child !== undefined && is_region(child) ? child.end.nextSibling : cursor.nextSibling
	}
	return children
}

// The fields a native element has (guide.md §4.6), over a DOM element.
const node_fields = {
	get x() {
		return box_of(this).left
	},
	get y() {
		return box_of(this).top
	},
	get width() {
		return box_of(this).width
	},
	get height() {
		return box_of(this).height
	},
	get scroll_x() {
		return this.dom.scrollLeft
	},
	set scroll_x(value) {
		this.dom.scrollLeft = value
	},
	get scroll_y() {
		return this.dom.scrollTop
	},
	set scroll_y(value) {
		this.dom.scrollTop = value
	},
	get scroll_width() {
		return this.dom.scrollWidth
	},
	get scroll_height() {
		return this.dom.scrollHeight
	},
	get value() {
		return this.dom.value
	},
	set value(text) {
		this.dom.value = text
	},
	get checked() {
		return this.dom.checked
	},
	set checked(state) {
		this.dom.checked = state
	},
	get focused() {
		return document.activeElement === this.dom
	},
	get hovered() {
		return this.dom.matches(":hover")
	},
	get visible() {
		const box = box_of(this)
		return box.bottom > 0 && box.right > 0 && box.top < innerHeight / page_zoom() && box.left < innerWidth / page_zoom() && box.width > 0
	},
	get name() {
		return this.dom.getAttribute?.("name") ?? undefined
	},
	// as natively, where an element's attributes read as its fields
	get tabindex() {
		return this.dom.getAttribute?.("tabindex") ?? undefined
	},
	get tag() {
		return this.tag_name
	},
	get text() {
		return dom_nodes(this).map((dom) => (anchors.has(dom) ? "" : dom.textContent)).join("")
	},
	get parent() {
		return parent_of(this.dom)
	},
	get children() {
		return children_of(this)
	},
	get selection_start() {
		return this.dom.selectionStart
	},
	get selection_end() {
		return this.dom.selectionEnd
	},
	// a text box focused from code has its caret after its text, as natively (the browser puts it first)
	focus() {
		const typed_in = this.dom.localName === "input" || this.dom.localName === "textarea"
		const was_focused = document.activeElement === this.dom
		this.dom.focus()
		if (typed_in && was_focused === false && typeof this.dom.value === "string") {
			const end = this.dom.value.length
			try {
				this.dom.setSelectionRange(end, end)
			} catch (error) {
				// an input kind without a caret (a number box)
			}
		}
	},
	blur() {
		this.dom.blur()
	},
	// select() alone: all of the text, as natively
	select(start, end) {
		if (start === undefined) {
			this.dom.select()
		} else {
			this.dom.setSelectionRange(start, end ?? start)
		}
	},
	scroll_into_view() {
		this.dom.scrollIntoView({ block: "nearest" })
	},
	on_resize(callback) {
		let stopped = false
		const observer = new ResizeObserver((entries) => resized(entries, callback, stopped))
		observer.observe(this.dom)
		function stop() {
			stopped = true
			observer.disconnect()
		}
		return stop
	},
}

function resized(entries, callback, stopped) {
	if (stopped === false) {
		const box = entries[entries.length - 1].borderBoxSize?.[0]
		const rectangle = entries[entries.length - 1].target.getBoundingClientRect()
		callback({ width: box?.inlineSize ?? rectangle.width, height: box?.blockSize ?? rectangle.height })
	}
}

export function node_from(dom) {
	return dom === null || dom === undefined ? undefined : node_of.get(dom)
}

function wrap(dom, tag_name) {
	const node = Object.create(node_fields)
	node.dom = dom
	node.tag_name = tag_name
	node.listeners = new Map()
	node_of.set(dom, node)
	return node
}

// "#region" is a run of children with no box of its own (For, Show): two
// anchors.
export function element(tag) {
	let node
	if (tag === "#region") {
		node = wrap(anchor(), tag)
		node.end = anchor()
		anchors.add(node.dom)
		anchors.add(node.end)
		region_of_end.set(node.end, node)
		document.createDocumentFragment().append(node.dom, node.end)
	} else {
		node = wrap(document.createElement(tag), tag)
	}
	return node
}

function anchor() {
	return document.createTextNode("")
}

export function text(content) {
	return wrap(document.createTextNode(content), "#text")
}

export function is_node(value) {
	return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === node_fields
}

export function set_text(node, content) {
	node.dom.textContent = content
}

// An element holding text lays it out as a paragraph (spec-css.md): with
// inline elements among the text, block, not flex ("inline"); text alone stays
// a flex box whose one anonymous item is the paragraph, so align-items and
// justify-content place it as natively ("plain").
function mark_text(holder) {
	const children = [...holder.childNodes]
	const has_text = children.some((child) => child.nodeType === Node.TEXT_NODE && anchors.has(child) === false && child.textContent !== "")
	const has_elements = children.some((child) => child.nodeType === Node.ELEMENT_NODE)
	if (has_text) {
		holder.setAttribute("data-text", has_elements ? "inline" : "plain")
	} else if (holder.hasAttribute("data-text")) {
		holder.removeAttribute("data-text")
	}
}

// The element whose text changed: a region's text is its parent element's.
function refresh_text(dom) {
	if (dom !== null && dom.nodeType === Node.ELEMENT_NODE) {
		mark_text(dom)
	}
}

// a text, or an element after a text (a line's tabs, then its coloured tokens): the holder marked
// again, else it stays "plain", a flex box that draws no text of only white space
export function append(parent, child) {
	const container = container_of(parent)
	container.insertBefore(to_insert(child), end_of(parent))
	inserted()
	if (child.tag_name === "#text" || is_region(child) || (container !== null && container.nodeType === Node.ELEMENT_NODE && container.hasAttribute("data-text"))) {
		refresh_text(container)
	}
}

// The children in this order, moving only what is out of place (nano's
// add_element after the previous one): a node that stays is never taken out,
// so it keeps its focus, scroll and selection, as natively.
export function set_children(parent, children) {
	const container = container_of(parent)
	const end = end_of(parent)
	let cursor = is_region(parent) ? parent.dom.nextSibling : container.firstChild
	for (const child of children) {
		if (cursor === child.dom) {
			cursor = is_region(child) ? child.end.nextSibling : cursor.nextSibling
		} else {
			container.insertBefore(to_insert(child), cursor)
			inserted()
		}
	}
	while (cursor !== end) {
		const node = node_from(cursor)
		let next = cursor.nextSibling
		if (node !== undefined && is_region(node)) {
			next = node.end.nextSibling
			detach(node)
		} else {
			cursor.remove()
		}
		cursor = next
	}
	refresh_text(container)
}

export function remove(node) {
	const parent = node.dom.parentNode
	detach(node)
	refresh_text(parent)
}

export function set_class(node, classes) {
	node.dom.setAttribute("class", classes)
}

// A number is pixels, as the native style takes it.
export function set_style(node, property, value) {
	if (value === undefined || value === false) {
		node.dom.style.removeProperty(property)
	} else if (typeof value === "number" && unitless.has(property) === false) {
		node.dom.style.setProperty(property, `${value}px`)
	} else {
		node.dom.style.setProperty(property, String(value))
	}
}

const unitless = new Set(["opacity", "z-index", "flex", "flex-grow", "flex-shrink", "order", "font-weight", "line-height", "zoom"])

export function set_attribute(node, name, value) {
	const dom = node.dom
	if (name === "draw") {
		set_draw(node, value)
	} else if ((name === "width" || name === "height") && dom.tagName === "CANVAS") {
		set_size(node, name, value)
	} else if (name === "markup") {
		// markup the app wrote itself (a music sheet's SVG), put in the page as it is: the browser's alone
		dom.innerHTML = value ?? ""
	} else if (name === "checked") {
		dom.checked = Boolean(value)
	} else if (name === "value") {
		// the text the box holds already is not written again: a write ends an input method's composition
		// (the phone's Chinese keyboard, 1203-1) and moves the caret to the end
		const text = value ?? ""
		if (dom.value !== String(text)) {
			dom.value = text
		} else {
			// the same text
		}
	} else if (name === "src" && value instanceof Uint8Array) {
		// the blob's address given back once the picture is decoded (or fails): the image keeps
		// its pixels, and a paged view's pictures let go are not held by their addresses. An SVG (its
		// first byte "<": a PDF page drawn as vectors, 1110-6) is named so, or the browser draws nothing
		const named = value.length > 0 && value[0] === 0x3c ? { type: "image/svg+xml" } : {}
		const address = URL.createObjectURL(new Blob([value], named))
		dom.wanted_source = address
		if (dom.naturalWidth > 0) {
			// a picture shows already: the new one decoded first and put in only then, so the one before
			// stays until it can show, as the desktop does (a browser shows nothing while a new src
			// loads: a drawing flying in on a slide blinked at every step, 1118-16)
			const loading = new Image()
			loading.src = address
			loading.decode().then(() => show_source(dom, address), () => show_source(dom, address))
		} else {
			show_source(dom, address)
		}
	} else if (name === "src" && typeof value === "string" && /^[a-z]+:|^\/\//.test(value) === false) {
		dom.wanted_source = undefined
		set_source(dom, value)
	} else if (value === undefined || value === false) {
		dom.removeAttribute(name)
	} else if (value === true) {
		dom.setAttribute(name, "")
	} else {
		dom.setAttribute(name, String(value))
	}
}


// a picture's blob address put in its image, when it is still the latest one given (a later one
// may have come while it was decoded); else let go
function show_source(dom, address) {
	if (dom.wanted_source === address) {
		dom.onload = () => URL.revokeObjectURL(address)
		dom.onerror = () => URL.revokeObjectURL(address)
		dom.src = address
	} else {
		URL.revokeObjectURL(address)
	}
}

// An image's src: an asset's path
function set_source(dom, path) {
	dom.src = `assets/${path}`
}

// The event object of guide.md §4.5 is the DOM's own event: a handler is given to the browser as
// it is (on, below), so the dev tools name it and stop in it. The names fo has and the DOM does not
// are added to the DOM's events once, here; none of them changes a name the DOM has, so the page's
// other code (the PDF viewer, a chart library) reads its events as ever (1025-8).
function add_name(prototype, name, read) {
	Object.defineProperty(prototype, name, { configurable: true, get: read })
}

// the node whose handler runs, while it runs (the browser clears currentTarget after)
function listening_node(event) {
	return node_from(event.currentTarget)
}

function node_x() {
	const box = this.currentTarget?.getBoundingClientRect?.()
	return box !== undefined && this.clientX !== undefined ? (this.clientX - box.left) / page_zoom() : undefined
}

function node_y() {
	const box = this.currentTarget?.getBoundingClientRect?.()
	return box !== undefined && this.clientY !== undefined ? (this.clientY - box.top) / page_zoom() : undefined
}

function target_node() {
	return node_from(this.target) ?? listening_node(this)
}

function stop() {
	this.stopPropagation()
}

function prevent() {
	this.preventDefault()
}

add_name(Event.prototype, "node_x", node_x)
add_name(Event.prototype, "node_y", node_y)
add_name(Event.prototype, "target_node", target_node)
// whether a node inside the one whose handler runs has a handler for the event, run before it, as
// natively (runtime/ui/window.c sets it once a handler ran): a control's tap, which the library's
// opened file does not take as hiding its bars or turning its page (1109-11)
add_name(Event.prototype, "handled", function handled() {
	let found = false
	let dom = this.target
	while (dom !== null && dom !== undefined && dom !== this.currentTarget && found === false) {
		found = node_from(dom)?.listeners.has(this.type) === true
		dom = dom.parentNode
	}
	return found
})
// in the page's pixels (zoom.web.js), as a node's x and y
add_name(Event.prototype, "window_x", function window_x() {
	return this.clientX / page_zoom()
})
add_name(Event.prototype, "window_y", function window_y() {
	return this.clientY / page_zoom()
})
add_name(Event.prototype, "shift", function shift() {
	return this.shiftKey
})
add_name(Event.prototype, "alt", function alt() {
	return this.altKey
})
add_name(Event.prototype, "ctrl", function ctrl() {
	return this.ctrlKey
})
add_name(Event.prototype, "meta", function meta() {
	return this.metaKey
})
add_name(Event.prototype, "delta_x", function delta_x() {
	return this.deltaX
})
add_name(Event.prototype, "delta_y", function delta_y() {
	return this.deltaY
})
// a wheel turn's place in a trackpad's gesture, as natively (runtime/ui/window.c): "" for a mouse's
// wheel; the browser gives none, so a trackpad's is told by its legacy wheelDelta, three times its
// delta and the other way, where a mouse's wheel goes by 120 a notch (1104-7)
add_name(Event.prototype, "phase", function phase() {
	let result = ""
	const legacy = this.wheelDeltaY !== 0 ? this.wheelDeltaY : this.wheelDeltaX
	const delta = this.wheelDeltaY !== 0 ? this.deltaY : this.deltaX
	if (this.type === "wheel" && legacy !== undefined && legacy !== 0 && legacy === -3 * delta) {
		result = "changed"
	} else {
		// a mouse's wheel, or not a wheel
	}
	return result
})
add_name(Event.prototype, "pointer_id", function pointer_id() {
	return this.pointerId
})
add_name(Event.prototype, "pointer_type", function pointer_type() {
	return this.pointerType
})
add_name(Event.prototype, "value", function value() {
	return this.target?.value
})
add_name(Event.prototype, "dropped", function dropped() {
	return this.dataTransfer?.dropEffect !== undefined && this.dataTransfer.dropEffect !== "none"
})
Object.defineProperty(Event.prototype, "stop", { configurable: true, value: stop, writable: true })
Object.defineProperty(Event.prototype, "prevent", { configurable: true, value: prevent, writable: true })

// Nothing is dragged out of the page, as natively (an <img> or selected text
// would be): the press stays a press, its moves reach the node. A node made
// draggable ("true") drags, as natively (its dragstart, dragover, drop).
// A press within DRAG_EDGE of a draggable's left or right edge never drags it: the band is the box's own, as
// natively (runtime/ui/window.c draggable_at, 1124-9: a press meant for the side bar's divider dragged a tree row).
const DRAG_EDGE = 3
let pressed_x = 0

function note_press(event) {
	pressed_x = event.clientX
}

function no_drag(event) {
	const element = event.target instanceof Element ? event.target : event.target?.parentElement
	const draggable = element?.closest?.("[draggable=true]") ?? null
	if (draggable === null) {
		event.preventDefault()
	} else {
		const box = draggable.getBoundingClientRect()
		if (pressed_x < box.left + DRAG_EDGE || pressed_x > box.right - DRAG_EDGE) {
			event.preventDefault()
		}
	}
}

document.addEventListener("pointerdown", note_press, true)
document.addEventListener("dragstart", no_drag)

// whether the target or a node it is in has a handler for name
function handled_on_path(event, name) {
	let found = false
	let dom = event.target
	while (dom !== null && dom !== undefined && found === false) {
		found = node_from(dom)?.listeners.has(name) === true
		dom = dom.parentNode
	}
	return found
}

// The element pressed keeps the pointer's moves and its release, as natively,
// so they reach every node it is in that listens (not only the outermost);
// captured once the pointer moves: captured at the press, the browser would
// give the click to the pressed element instead of the child under the pointer. Not on selectable
// text (user-select: text, a text view's lines): captured, its selection stays in the line pressed.
// Only a press a node handles (a pointerdown handler on the path)
function capture_on_move(down_event) {
	const element = down_event.target
	if (handled_on_path(down_event, "pointerdown")) {
		const selectable = element instanceof Element && getComputedStyle(element).userSelect === "text"
		function moved(move_event) {
			if (move_event.pointerId === down_event.pointerId && (move_event.buttons & 1) !== 0 && selectable === false) {
				element.setPointerCapture?.(down_event.pointerId)
			}
			finish()
		}
		function finish() {
			document.removeEventListener("pointermove", moved, true)
			document.removeEventListener("pointerup", finish, true)
		}
		document.addEventListener("pointermove", moved, true)
		document.addEventListener("pointerup", finish, true)
	} else {
		// no node of ours takes this press
	}
}

// a node with a menu of its own shows only that one, as natively: never the browser's beside it
// (before any handler runs, so one that stops the event still keeps the browser's away)
function no_browser_menu(event) {
	if (handled_on_path(event, "contextmenu")) {
		event.preventDefault()
	} else {
		// the browser's own menu
	}
}

// Two fingers on the page are a view's pinch, never the browser's pan of the scroll box under them,
// as natively (a pinch's moves are prevented there, explorer/ui/base/pinch.js): a pointermove's
// preventDefault stops no scroll in a browser, so the box's own pan took the two fingers now and
// then, cancelled their pointers and the pinch did nothing (1110-4: a PDF zoomed all the way could
// not be zoomed back). A finger alone still scrolls; the page itself never zooms (platform/ios/webview.m).
function no_two_finger_pan(event) {
	if (event.touches.length >= 2 && event.cancelable) {
		event.preventDefault()
	} else {
		// one finger, or a pan the browser has already begun
	}
}

// The part of the page a selection that starts at node stays in (1125-18), as natively (runtime/ui/window.c
// selection_region): the side of a divider (role="separator", explorer/ui/base/Dividers.jsx) it is on, the
// innermost one (the side bar or a pane, a deck's slide list or its slide); else the open modal dialog, else none.
function selection_region(node) {
	let region = undefined
	let cursor = node?.nodeType === Node.ELEMENT_NODE ? node : node?.parentElement
	while (region === undefined && cursor !== null && cursor !== undefined && cursor !== document.body) {
		const parent = cursor.parentElement
		if (cursor.getAttribute("aria-modal") === "true" || (parent !== null && parent.querySelector(":scope > [role=separator]") !== null && cursor.getAttribute("role") !== "separator")) {
			region = cursor
		} else {
			cursor = parent
		}
	}
	return region
}

// A selection dragged past its part's edge ends at that edge: the browser would carry it on into the side bar
// beside a pane. Its end is moved back to the region's last (or first) place, its start kept.
function bound_selection() {
	const selection = document.getSelection()
	if (selection !== null && selection.rangeCount > 0 && selection.isCollapsed === false) {
		const region = selection_region(selection.anchorNode)
		if (region !== undefined && region.contains(selection.focusNode) === false) {
			const after = (selection.anchorNode.compareDocumentPosition(selection.focusNode) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
			selection.setBaseAndExtent(selection.anchorNode, selection.anchorOffset, region, after ? region.childNodes.length : 0)
		} else {
			// inside its part, or a part of none
		}
	} else {
		// nothing selected
	}
}

document.addEventListener("selectionchange", bound_selection)
document.addEventListener("pointerdown", capture_on_move, true)
document.addEventListener("touchmove", no_two_finger_pan, { capture: true, passive: false })
document.addEventListener("contextmenu", no_browser_menu, true)

// handler is given to the browser itself: the dev tools' Event Listeners name it, a click
// breakpoint stops in it. A new handler for the same event takes the old one's place
export function on(node, event, handler) {
	const previous = node.listeners.get(event)
	if (previous !== undefined) {
		node.dom.removeEventListener(event, previous)
		node.listeners.delete(event)
	}
	if (typeof handler === "function") {
		node.listeners.set(event, handler)
		node.dom.addEventListener(event, handler)
	}
}

// in a region: the first of its children that is the one or holds it
export function find(name, inside) {
	const selector = `[name="${CSS.escape(name)}"]`
	let found = null
	if (inside === undefined) {
		found = document.querySelector(selector)
	} else if (is_region(inside)) {
		for (const dom of region_content(inside)) {
			if (found === null && dom.nodeType === Node.ELEMENT_NODE) {
				found = dom.matches(selector) ? dom : dom.querySelector(selector)
			}
		}
	} else {
		found = inside.dom.querySelector(selector)
	}
	return node_from(found)
}

function dump_into(parts, dom) {
	if (anchors.has(dom)) {
		// a region's anchor: its children are written as the parent's
	} else if (dom.nodeType === Node.TEXT_NODE) {
		// <, > and & as entities, as natively (runtime/ui/ui.c dump_text)
		parts.push(dom.textContent.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
	} else {
		parts.push(`<${dom.localName}`)
		for (const attribute of dom.attributes) {
			if (attribute.name === "style") {
				const declarations = [...dom.style].map((name) => `${name}: ${dom.style.getPropertyValue(name)}; `)
				parts.push(` style="${declarations.join("")}"`)
			} else if (attribute.name !== "data-text" && attribute.name !== "data-src") {
				// a quote in the value as &quot;, as natively (runtime/ui/ui.c dump_attribute)
				parts.push(` ${attribute.name}="${attribute.value.replaceAll('"', "&quot;")}"`)
			}
		}
		parts.push(">")
		for (const child of dom.childNodes) {
			dump_into(parts, child)
		}
		parts.push(`</${dom.localName}>`)
	}
}

export function dump(node) {
	const parts = []
	for (const dom of dom_nodes(node)) {
		dump_into(parts, dom)
	}
	return parts.join("")
}

// $(name, inside): an element by its name attribute (guide.md §4.6)
globalThis.$ = find
