// game/drive/panel.jsx — the driver's seat, lying in two hands, over the road: at the left the brake's card, the wider one, and beside it the
// gas, a thumb pushing their knobs down; at the right the gears P, R and D over one another; in the middle, on the steering wheel, three
// round buttons: the directions' voice, the engine and the map. A button that is on is amber, one that is off white. No stalk is drawn over
// the road from the driver's seat: a thumb takes the car's own one by its amber handle beside the steering wheel and pushes it up or down;
// the wheel itself hears no finger.
//
//   <Panel held={held} state={state} to_map={to_map} map_shown={map_shown} switch_map={switch_map} guided={guided} spoken={spoken} choose_spoken={choose_spoken} view={view} next_view={next_view} halted={halted} go_on={go_on} problem={problem} />
// held: what the hands do now, written by this panel: { gas, brake (0 to 1), signal (-1, 0, 1), start (times the button was pressed), gear
// ("P", "R" or "D") }; state: a ref of the car's state (drive.js); to_map(): the Return button at the top right was pressed: the drive ends,
// back to picking a start. map_shown: a ref, whether the map of the streets round the car is shown; its button right of the engine's and a tap
// on the map itself switch_map(). guided: a ref, whether the drive has directions (guide.js); then a button left of the engine's turns their
// voice off and on: spoken, a ref, choose_spoken(true or false). view: a ref, from where the road is seen (views.js); the button at the top
// left says it, next_view() goes on to the next. halted: a ref, the drive holds still; then a tap anywhere is go_on(). problem: a ref, what
// keeps the phone from steering, or "".
// The stalk follows state.signal whenever that changes (a signal that went off by itself, a keyboard), and the gears' letters what the car
// was last told.
import "game/drive/panel.css"
import { Show, ref, computed, effect } from "lib/ui/ui.js"
import { Pedal, Stalk, stalk_hold } from "game/drive/panel_controls.jsx"
import { PanelIcon } from "game/drive/panel_icon.jsx"
import { stalk_touched, map_touched } from "game/drive/scene.js"
import { translate } from "lib/language.js"

const GREEN = "#35d07f"
const AMBER = "#ffb24a"
const WHITE = "#e7ecf0"
// the pedals' own
const GAS_GREEN = "#5fd98a"
const BRAKE_RED = "#ff6b5e"
// as they stand in a car
const GEARS = ["P", "R", "D"]
const SIGNALS = [-1, 0, 1]

// a ref that follows one thing of the car's state, written only when it changes, so nothing else is drawn again
function followed(state, read) {
	const value = ref(read(state.value))
	// writes it when it is no longer what it was
	function follow() {
		const now = read(state.value)
		if (now !== value.value) {
			value.value = now
		} else {
			// as it was
		}
	}
	effect(follow)
	return value
}

export function Panel({ held, state, to_map, map_shown, switch_map, guided, spoken, choose_spoken, view, next_view, halted, go_on, problem }) {
	const fingers = new Map()
	const signal = ref(held.signal)
	const starting = ref(false)
	const lit = followed(state, (car) => car.signal_lit ? car.signal : 0)
	const engine = followed(state, (car) => car.engine)
	const gear = followed(state, (car) => car.car.switched)
	const car_signal = followed(state, (car) => car.signal)
	// the car's own stalk is in the picture
	const in_seat = computed(() => view.value === "driver")
	let seen_signal = car_signal.value

	// the stalk goes where the car says when the car changed by itself
	function follow_signal() {
		if (car_signal.value !== seen_signal) {
			seen_signal = car_signal.value
			signal.value = car_signal.value
			held.signal = car_signal.value
		} else {
			// the car did not change it
		}
	}
	effect(follow_signal)

	// the indicator's stalk put somewhere
	function choose_signal(value) {
		signal.value = value
		held.signal = value
	}
	const take_signal = stalk_hold({ positions: SIGNALS, level: signal, choose: choose_signal, fingers })
	// a thumb on what the picture shows: the car's own stalk, which it pushes up (to the right) or down (to the left), or the map, which a tap
	// closes
	function press_picture(event) {
		if (in_seat.value && stalk_touched(event.clientX, event.clientY)) {
			take_signal(event)
		} else if (map_touched(event.clientX, event.clientY)) {
			tap(event, switch_map)
		} else {
			// on the road, the dashboard, or the steering wheel: only the phone's tilt turns that (hands.js)
		}
	}
	// a finger moved: the control it holds hears it
	function move(event) {
		const finger = fingers.get(event.pointerId)
		if (finger !== undefined) {
			finger.move(event)
		} else {
			// a finger on nothing
		}
	}
	// a finger let go, or the system took it
	function release(event, cancelled) {
		const id = event.pointerId
		const finger = fingers.get(id)
		if (finger !== undefined) {
			fingers.delete(id)
			finger.lift(event, cancelled)
		} else {
			// a finger on nothing
		}
	}
	// the engine's button: pressed the moment the thumb lands
	function press_start(event) {
		event.preventDefault()
		held.start += 1
		starting.value = true
		fingers.set(event.pointerId, { move: () => undefined, lift: () => starting.value = false })
	}
	// P, R or D: the letter that is tapped
	function choose_gear(event, letter) {
		event.preventDefault()
		held.gear = letter
	}
	// what works when the finger lets go where it landed, so a brush does nothing
	function tap(event, act) {
		event.preventDefault()
		const landed_x = event.clientX
		const landed_y = event.clientY
		function lift(up, cancelled) {
			if (cancelled === false && Math.hypot(up.clientX - landed_x, up.clientY - landed_y) < 20) {
				act()
			} else {
				// slid away: not meant
			}
		}
		fingers.set(event.pointerId, { move: () => undefined, lift })
	}
	// the drive ends, the pedals let go
	function leave() {
		held.gas = 0
		held.brake = 0
		to_map()
	}
	// the directions' voice: off and on
	function press_voice(event) {
		event.preventDefault()
		choose_spoken(spoken.value === false)
	}
	function press_cover(event) {
		event.preventDefault()
		go_on()
	}
	// from where the road is seen: the next
	function press_view(event) {
		event.preventDefault()
		next_view()
	}
	// where that is, in a word
	function view_word() {
		return { driver: translate("Driver"), hood: translate("Hood"), behind: translate("Behind"), above: translate("Above") }[view.value]
	}
	// what the engine's button does
	function engine_word() {
		let word = translate("Start Engine")
		if (engine.value === "running") {
			word = translate("Stop Engine")
		} else if (engine.value === "starting") {
			word = translate("Starting")
		} else {
			// off
		}
		return word
	}
	return (
		<div class="panel" name="panel" onpointermove={move} onpointerup={(event) => release(event, false)} onpointercancel={(event) => release(event, true)}>
			<div class="picture_touch" name="picture_touch" onpointerdown={press_picture} />
			<Show when={computed(() => in_seat.value === false)}>
				{() => <Stalk name="indicator" positions={SIGNALS} level={signal} choose={choose_signal} fingers={fingers}>
					<PanelIcon name="arrow_left" size={30} colour={() => lit.value === -1 ? GREEN : "#46525c"} filled={() => lit.value === -1} />
					<PanelIcon name="arrow_right" size={30} colour={() => lit.value === 1 ? GREEN : "#46525c"} filled={() => lit.value === 1} />
				</Stalk>}
			</Show>
			<div class="corner_button view_button" name="view_button" title={translate("The next view")} onpointerdown={press_view}>
				<PanelIcon name="view" size={18} colour={() => "#ffffff"} />
				<span class="view_word">{() => view_word()}</span>
			</div>
			<div class="corner_button return_button" name="return_button" title={translate("Return")} onpointerdown={(event) => tap(event, leave)}>
				<PanelIcon name="return" size={20} colour={() => "#ffffff"} />
			</div>
			<Pedal name="brake" title={translate("Brake")} colour={BRAKE_RED} held={held} fingers={fingers} />
			<Pedal name="gas" title={translate("Gas")} colour={GAS_GREEN} held={held} fingers={fingers} />
			<div class={() => `engine engine_${engine.value}${starting.value ? " engine_pressed" : ""}`} name="engine" title={() => engine_word()} onpointerdown={press_start}>
				<PanelIcon name="power" size={30} colour={() => engine.value === "off" ? WHITE : AMBER} />
			</div>
			<div class="card gears" name="gears">
				{GEARS.map((letter) => <span class={() => gear.value === letter ? "gear gear_here" : "gear"} name={`gear_${letter}`} onpointerdown={(event) => choose_gear(event, letter)}>{letter}</span>)}
			</div>
			<div class={() => map_shown.value ? "round_button round_button_on map_switch" : "round_button map_switch"} name="map_switch" title={translate("Map")} onpointerdown={(event) => tap(event, switch_map)}>
				<PanelIcon name="map" size={22} colour={() => map_shown.value ? AMBER : WHITE} />
			</div>
			<Show when={guided}>
				{() => <div class={() => spoken.value ? "round_button round_button_on voice_button" : "round_button voice_button"} name="voice_button" title={translate("Spoken directions")} onpointerdown={press_voice}>
					<PanelIcon name={() => spoken.value ? "voice" : "voice_off"} size={22} colour={() => spoken.value ? AMBER : WHITE} />
				</div>}
			</Show>
			<Show when={computed(() => problem.value !== "")}>
				{() => <div class="problem" name="problem"><div class="problem_words">{() => problem.value}</div></div>}
			</Show>
			<Show when={halted}>
				{() => <div class="cover" name="cover" title={translate("Go On")} onpointerdown={press_cover}>
					<div class="cover_button">
						<PanelIcon name="play" size={40} colour={() => AMBER} />
					</div>
				</div>}
			</Show>
		</div>
	)
}
