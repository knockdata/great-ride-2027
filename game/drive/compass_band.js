// game/drive/compass_band.js — the compass on the windscreen itself, over the road, as a head-up display throws it there (1223-6): a band of
// the ways that lie before the car, the one it goes in the middle over a small mark. The road shows through it.
//
//   draw_compass(canvas, box, heading, under, alone)    heading: degrees clockwise from north; under: points under the box's top where
//                                                       something stands already; alone: on the phone's own screen, else on a TV.
//                                                       Answers how far down it reaches
import { translate } from "lib/language.js"
import { glass_words } from "game/drive/words.js"

const MARK = "#ffb531"
const WHITE = "255, 255, 255"
const NORTH = "255, 112, 84"
// English has letters for the ways round a compass, another language its own words
const WAYS = [["N", "North"], ["NE", "Northeast"], ["E", "East"], ["SE", "Southeast"], ["S", "South"], ["SW", "Southwest"], ["W", "West"], ["NW", "Northwest"]].map(([letters, word]) => translate(word) === word ? letters : translate(word))
// it shows so much to each side of the car's way, a line every so many degrees, and its ends fade over this share
const REACH = 75
const STEP = 15
const FADES = 0.35

export function draw_compass(canvas, box, heading, under, alone) {
	const high = alone ? Math.max(22, box.height * 0.036) : box.height * 0.04
	const half_wide = high * 5
	const top = box.y + Math.max(under + high * 0.2, alone ? 8 : box.height * 0.035)
	const [x, y] = [box.x + box.width / 2, top + high / 2]
	for (let degrees = Math.ceil((heading - REACH) / STEP) * STEP; degrees <= heading + REACH; degrees += STEP) {
		const share = (degrees - heading) / REACH
		const shown = Math.min(1, (1 - Math.abs(share)) / FADES)
		const at = x + share * half_wide
		if (degrees % 45 === 0) {
			const way = ((degrees / 45) % 8 + 8) % 8
			const main = way % 2 === 0
			glass_words(canvas, WAYS[way], at, y, { size: high * (main ? 0.72 : 0.54), weight: main ? 700 : 600, align: "center" }, way === 0 ? NORTH : WHITE, main ? shown : shown * 0.9)
		} else {
			const long = high * 0.13
			const line_width = high * 0.075
			canvas.line(at + 0.5, y - long + 0.7, at + 0.5, y + long + 0.7, { stroke: `rgba(0, 0, 0, ${(0.45 * shown).toFixed(2)})`, line_width })
			canvas.line(at, y - long, at, y + long, { stroke: `rgba(${WHITE}, ${(0.85 * shown).toFixed(2)})`, line_width })
		}
	}
	const [foot, half] = [y + high * 0.72, high * 0.18]
	canvas.path([x, foot - half * 1.3, x - half, foot, x + half, foot], { fill: MARK, close: true })
	return foot - box.y
}
