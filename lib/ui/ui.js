// lib/ui/ui.js — the page's elements: JSX (create_element, put before each .jsx file by vite.config.js), For and Show (components.js) over
// the DOM (dom.js) and the reactive core (signal.js).
import "lib/ui/base.css"
import { ref, computed, effect, watch, untrack, batch, is_ref, scope, dispose, on_dispose } from "lib/ui/signal.js"
import { element, text, is_node, set_text, append, set_children, set_class, set_style, set_attribute, on } from "lib/ui/dom.js"
import { components } from "lib/ui/components.js"

export { ref, computed, effect, watch, untrack, batch, is_ref, scope, dispose, on_dispose }
export const { create_element, For, Show } = components({ ref, effect, untrack, is_ref, scope, dispose, on_dispose, watch, element, text, is_node, set_text, append, set_children, set_class, set_style, set_attribute, on })
