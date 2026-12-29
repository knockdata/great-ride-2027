// game/drive/panel_icon.jsx — the phone's few line icons, drawn on a small canvas in lucide's 24 point grid: the app then
// needs no icon font among its assets.
//
//   <PanelIcon name="power" size={30} colour={() => "#fff"} />
// name: "power", "map", "return" (an arrow that turns back), "voice", "voice_off", "play", "view" (an eye), "chevron_down", "arrow_left",
// "arrow_right" (the dashboard's arrows, filled when filled={() => true}); or a function that answers one

// the points of an arc round (x, y), from one angle to another in degrees clockwise from the right
function arc_points(x, y, radius, from, to) {
	const points = []
	const pieces = 24
	for (let piece = 0; piece <= pieces; piece += 1) {
		const angle = (from + (to - from) * piece / pieces) * Math.PI / 180
		points.push(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius)
	}
	return points
}

// each icon's strokes, as lists of x, y in the 24 point grid
const STROKES = {
	power: [arc_points(12, 13, 9, -55, 235), [12, 2, 12, 12]],
	return: [[9, 14, 4, 9, 9, 4], [20, 20, 20, 13, ...arc_points(16, 13, 4, 0, -90), 4, 9]],
	map: [[3, 6, 9, 3, 15, 6, 21, 3, 21, 18, 15, 21, 9, 18, 3, 21, 3, 6], [9, 3, 9, 18], [15, 6, 15, 21]],
	voice: [[3, 9, 7, 9, 12, 5, 12, 19, 7, 15, 3, 15, 3, 9], arc_points(12, 12, 4.5, -45, 45), arc_points(12, 12, 8.5, -45, 45)],
	view: [[2, 12, ...arc_points(12, 17.3, 11.3, -152, -28), 22, 12], [2, 12, ...arc_points(12, 6.7, 11.3, 152, 28), 22, 12], arc_points(12, 12, 3, 0, 360)],
	voice_off: [[3, 9, 7, 9, 12, 5, 12, 19, 7, 15, 3, 15, 3, 9], [16, 9, 22, 15], [22, 9, 16, 15]],
	play: [[7, 4, 20, 12, 7, 20, 7, 4]],
	chevron_down: [[1.5, 7, 12, 17, 22.5, 7]],
	arrow_left: [[2, 12, 11, 3, 11, 8, 22, 8, 22, 16, 11, 16, 11, 21, 2, 12]],
	arrow_right: [[22, 12, 13, 3, 13, 8, 2, 8, 2, 16, 13, 16, 13, 21, 22, 12]],
}

// an icon's inside, an arrow's as two convex pieces, which canvas.path can fill
const INSIDES = {
	arrow_left: [[2, 12, 11, 3, 11, 21], [11, 8, 22, 8, 22, 16, 11, 16]],
	arrow_right: [[22, 12, 13, 3, 13, 21], [13, 8, 2, 8, 2, 16, 13, 16]],
}

export function PanelIcon({ name, size, colour, filled }) {
	// the icon's name now
	function shown() {
		return typeof name === "function" ? name() : name
	}
	// draws the icon's strokes, scaled from the 24 point grid to its size
	function draw(canvas) {
		const scale = size / 24
		const paint = colour()
		if (filled !== undefined && filled()) {
			for (const inside of INSIDES[shown()]) {
				canvas.path(inside.map((value) => value * scale), { fill: paint })
			}
		} else {
			// lines only
		}
		for (const stroke of STROKES[shown()]) {
			canvas.path(stroke.map((value) => value * scale), { stroke: paint, line_width: 2 * scale })
		}
	}
	return <canvas class="panel_icon" width={size} height={size} style={{ height: `${size}px`, width: `${size}px` }} draw={draw} />
}
