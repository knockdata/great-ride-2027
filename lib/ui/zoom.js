// lib/ui/zoom.web.js — the page's zoom (app.web.css :root's zoom, Settings → Appearance → Font Size,
// 1123-3). The browser gives a pointer's place and a box's rectangle in the window's pixels, while a left,
// a top or a width the page sets is in its own, the window's divided by the zoom. Natively the tree is
// laid out in its own pixels and every place handed to the app is in them (runtime/ui/window.c
// fold_window_zoom); so here too: what lib/ui hands the app is divided by the zoom (1125-10).
export function page_zoom() {
	return document.documentElement.currentCSSZoom ?? 1
}

// a rectangle of the window's pixels in the page's own
export function page_box(box) {
	const zoom = page_zoom()
	return {
		left: box.left / zoom,
		top: box.top / zoom,
		right: box.right / zoom,
		bottom: box.bottom / zoom,
		width: box.width / zoom,
		height: box.height / zoom,
	}
}
