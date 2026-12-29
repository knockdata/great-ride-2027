// lib/ui/components.js — JSX (create_element), For and Show, over the primitives lib/ui/ui.js passes in.

export function components(primitives) {
	const { ref, effect, untrack, is_ref, scope, dispose, on_dispose, watch, element, text, is_node, set_text, append, set_children, set_class, set_style, set_attribute, on } = primitives

	function text_of(value) {
		let result = ""
		if (value !== undefined && value !== false && value !== true) {
			result = String(value)
		}
		return result
	}

	// Anything JSX can hold as a child, as a flat list of nodes.
	function to_nodes(child, nodes) {
		if (Array.isArray(child)) {
			for (const item of child) {
				to_nodes(item, nodes)
			}
		} else if (is_node(child)) {
			nodes.push(child)
		} else if (is_ref(child)) {
			const node = text("")
			effect(() => set_text(node, text_of(child.value)))
			nodes.push(node)
		} else if (typeof child === "function") {
			nodes.push(Dynamic(child))
		} else if (child !== undefined && child !== false && child !== true) {
			nodes.push(text(String(child)))
		}
		return nodes
	}

	// What a function child shows: its nodes, or, when making them throws, the error
	// in their place (class "render_error"), so the rest of the window still works.
	function render_nodes(render) {
		let nodes
		try {
			nodes = to_nodes(render(), [])
		} catch (error) {
			console.error("Uncaught", error)
			const node = element("div")
			set_class(node, "render_error")
			append(node, text(error.message !== undefined ? `${error.name ?? "Error"}: ${error.message}` : String(error)))
			nodes = [node]
		}
		return nodes
	}

	// A child written as a function re-renders when what it reads changes. What a
	// re-render makes (in an effect run, outside the scope the child was made in)
	// goes when that scope does.
	function Dynamic(render) {
		const region = element("#region", "Dynamic")
		let created
		effect(() => {
			if (created !== undefined) {
				dispose(created)
			}
			const [result, made] = scope(() => render_nodes(render))
			created = made
			set_children(region, result)
		})
		on_dispose(() => dispose(created))
		return region
	}

	// Set now, or keep in sync when value is a ref, computed or function.
	function bind(value, apply_value) {
		if (is_ref(value)) {
			effect(() => apply_value(value.value))
		} else if (typeof value === "function") {
			effect(() => apply_value(value()))
		} else {
			apply_value(value)
		}
	}

	function apply_property(node, key, value) {
		if (key.startsWith("on") && key.length > 2) {
			on(node, key.slice(2).toLowerCase(), value)
		} else if (key === "draw") {
			set_attribute(node, key, value)
		} else if (key === "ref") {
			if (typeof value === "function") {
				value(node)
			} else {
				value.value = node
			}
		} else if (key === "style" && typeof value === "object" && is_ref(value) === false) {
			for (const [name, style_value] of Object.entries(value)) {
				bind(style_value, (current) => set_style(node, name, current))
			}
		} else if (key === "class" || key === "className") {
			bind(value, (current) => set_class(node, text_of(current)))
		} else {
			bind(value, (current) => set_attribute(node, key, current))
		}
	}

	// JSX: <div class="a">text</div> → create_element("div", { class: "a" }, "text")
	function create_element(type, given, ...children) {
		// <li> without an attribute is given null
		const props = given ?? {}
		let result
		if (type === undefined) {
			result = children
		} else if (typeof type === "function") {
			result = type(props, children)
		} else {
			const node = element(type)
			for (const [key, value] of Object.entries(props)) {
				apply_property(node, key, value)
			}
			for (const child of to_nodes(children, [])) {
				append(node, child)
			}
			result = node
		}
		return result
	}

	// an object's id, else a string or number itself, else the index
	function key_of(item, index) {
		let key = index
		if (typeof item === "object" && item?.id !== undefined) {
			key = item.id
		} else if (typeof item === "string" || typeof item === "number") {
			key = item
		}
		return key
	}

	// <For each={items}>{(item, index) => <li>{item.name}</li>}</For>
	// An item keeps its nodes while its key (id, else value) stays the same, and its index too when the render
	// function takes one (a row after a closed one moves up and is not made again, 1111-22).
	function For(props, children) {
		const render = children[0]
		const region = element("#region", "For")
		let rendered = new Map()
		function update(list) {
			const next = new Map()
			const nodes = []
			list.forEach((item, index) => {
				let key = key_of(item, index)
				if (next.has(key)) {
					key = `${key}#${index}`
				}
				let entry = rendered.get(key)
				if (entry === undefined || entry.item !== item || (entry.index !== index && render.length > 1)) {
					if (entry !== undefined) {
						dispose(entry.created)
					}
					const [output, created] = scope(() => to_nodes(render(item, index), []))
					entry = { item, index, nodes: output, created }
				}
				next.set(key, entry)
				for (const node of entry.nodes) {
					nodes.push(node)
				}
			})
			for (const [key, entry] of rendered) {
				if (next.has(key) === false) {
					dispose(entry.created)
				}
			}
			rendered = next
			set_children(region, nodes)
		}
		effect(() => {
			const source = props.each
			const list = (is_ref(source) ? source.value : source) ?? []
			untrack(() => update(list))
		})
		on_dispose(() => rendered.forEach((entry) => dispose(entry.created)))
		return region
	}

	// <Show when={is_open}>{() => <p>open</p>}</Show>
	// What it shows is a function, so that it is made only once the condition is true, in a fresh scope each time.
	function Show(props, children) {
		const region = element("#region", "Show")
		let shown
		let created
		function update(visible) {
			if (created !== undefined) {
				dispose(created)
			}
			const [output, made] = scope(() => visible ? to_nodes(children.map((make) => make()), []) : [])
			created = made
			set_children(region, output)
		}
		effect(() => {
			const source = props.when
			const visible = Boolean(is_ref(source) ? source.value : typeof source === "function" ? source() : source)
			if (visible !== shown) {
				shown = visible
				untrack(() => update(visible))
			}
		})
		on_dispose(() => dispose(created))
		return region
	}

	return { create_element, For, Show }
}
