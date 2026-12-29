// game/drive/panel_controls.jsx — the things a thumb holds on the driver's seat (panel.jsx): a pedal and a stalk.
//
//   <Pedal name="brake" title="Brake" colour="#ff6b5e" held={held} fingers={fingers} />     writes held[name], 0 to 1
//   <Stalk positions={[-1, 0, 1]} level={level} choose={choose} fingers={fingers}>header</Stalk>
//   stalk_hold({ positions, level, choose, fingers })     take(event): a finger takes such a stalk wherever it is drawn: pushed up or
//                                                         down it goes a place for every so many points; a touch alone never moves it.
//
// A pedal is a card with a knob at its top, which a thumb pushes down, as a foot does: the lower, the more; the signs under it show the way. It hears only a thumb on the pedal itself, as wide as it is seen, and gives nothing while the thumb is off it to a side.
// fingers: a Map of pointerId → { move(event), lift(event) }. A control puts the finger that landed on it there; the panel
// hands every later event of that finger to it, so a thumb keeps its control wherever it slides, and two thumbs never
// disturb each other.
import { ref } from "lib/ui/ui.js"
import { PanelIcon } from "game/drive/panel_icon.jsx"

// the room between a pedal's knob and its card's edge, in points (panel.css)
const KNOB_EDGE = 4
// a thumb that slid so far off a pedal to a side, in points, is no longer on it
const PEDAL_BESIDE = 20
// how plain the signs under a knob are, from the top down: the way it goes
const CHEVRONS = [0.35, 0.6, 1]
// a thumb's way that moves a stalk one place: from the car's own stalk to the phone's lower edge there are 50 points
const STALK_PLACE = 24
// a stalk's arm, in points from its hub to the middle of its knob, and the degrees between two places
const STALK_ARM = 108
const STALK_DEGREES = 14
const STALK_HUB_Y = 104

export function Pedal({ name, title, colour, held, fingers }) {
	// how far the knob stands under its place, in points
	const sunk = ref(0)
	const touched = ref(false)
	let holder = undefined
	let landed = 0

	// how far the knob goes, from its card's top to its foot
	function travel() {
		return Math.max(1, $pedal.height - $knob.height - KNOB_EDGE * 2)
	}
	// how hard the pedal is pressed now, shown and said to the car in the same moment
	function press(share) {
		sunk.value = share * travel()
		held[name] = share
	}
	// the thumb on the pedal: the knob follows it down from where it landed, and falls back while the thumb is beside it
	function move(event) {
		const on_pedal = event.clientX > $pedal.x - PEDAL_BESIDE && event.clientX < $pedal.x + $pedal.width + PEDAL_BESIDE
		press(on_pedal ? Math.max(0, Math.min(1, (event.clientY - landed) / travel())) : 0)
	}
	// let go: the knob springs back
	function lift() {
		holder = undefined
		touched.value = false
		press(0)
	}
	// a thumb takes hold where it lands on the pedal; a second finger on the same pedal is not heard
	function down(event) {
		event.preventDefault()
		if (holder === undefined) {
			holder = event.pointerId
			landed = event.clientY
			touched.value = true
			press(0)
			fingers.set(holder, { move, lift })
		} else {
			// already held
		}
	}
	const $knob = (
		<div class={() => touched.value ? "pedal_knob pedal_knob_held" : "pedal_knob"} style={{ transform: () => `translateY(${sunk.value}px)` }}>
			<div class="pedal_ridge" />
			<div class="pedal_ridge" />
			<div class="pedal_ridge" />
		</div>
	)
	const $pedal = (
		<div class={`card pedal pedal_${name}`} name={name} title={title} onpointerdown={down}>
			<div class="pedal_way">
				{CHEVRONS.map((plain) => <div class="pedal_chevron" style={{ opacity: plain }}><PanelIcon name="chevron_down" size={30} colour={() => colour} /></div>)}
			</div>
			{$knob}
		</div>
	)
	return $pedal
}

// the place so many places above (or below) another, kept on the stalk
function stalk_place(positions, from, places) {
	const index = Math.max(0, Math.min(positions.length - 1, positions.indexOf(from) + places))
	return positions[index]
}

export function stalk_hold({ positions, level, choose, fingers }) {
	let holder = undefined
	let landed = 0
	let landed_level = 0

	// pushed up or down: a place for every so many points
	function move(event) {
		const next = stalk_place(positions, landed_level, Math.round((landed - event.clientY) / STALK_PLACE))
		if (next !== level.value) {
			choose(next)
		} else {
			// stays
		}
	}
	// let go: it is where it was put
	function lift() {
		holder = undefined
	}
	// a second finger on the same stalk is not heard
	function take(event) {
		event.preventDefault()
		if (holder === undefined) {
			holder = event.pointerId
			landed = event.clientY
			landed_level = level.value
			fingers.set(holder, { move, lift })
		} else {
			// already held
		}
	}
	return take
}

export function Stalk({ name, positions, level, choose, fingers }, children) {
	const middle = (positions[0] + positions[positions.length - 1]) / 2
	const take = stalk_hold({ positions, level, choose, fingers })

	// where a place's dot stands, just past the knob's end
	function dot_style(position) {
		const angle = (position - middle) * STALK_DEGREES * Math.PI / 180
		const reach = STALK_ARM + 40
		return { left: `${153 - Math.cos(angle) * reach}px`, top: `${STALK_HUB_Y - Math.sin(angle) * reach - 3}px` }
	}
	// a thumb takes the lever wherever it lands on the stalk's box
	return (
		<div class="stalk" name={name} onpointerdown={take}>
			<div class="stalk_header">{children}</div>
			{positions.map((position) => <div class={() => level.value === position ? "stalk_dot stalk_dot_here" : "stalk_dot"} style={dot_style(position)} />)}
			<div class="stalk_arm" style={{ transform: () => `rotate(${(level.value - middle) * STALK_DEGREES}deg)` }}>
				<div class="stalk_rod" />
				<div class="stalk_knob">
					<div class="stalk_ring" />
					<div class="stalk_ring" />
				</div>
			</div>
			<div class="stalk_hub" />
		</div>
	)
}
