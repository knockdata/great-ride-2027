// game/car/car.js — the car as a machine (1223-6): an ordinary petrol car of 1,500 kg with an automatic gearbox of seven
// gears. No road here: drive.js says how steep the ground is and how much the tyres hold.
//
//   car_start()                                        engine off, in P, cold
//   engine_step(car, driver, delta, numbers, events)   the button, the starter, the gear switch, the gearbox, the turns,
//                                                      the temperature and the fuel
//   speed_step(car, slope, grip, delta, numbers)       the speed after this step (slope: the ground's, radians, + uphill)
//   steer_step(car, driver, helped, grip, delta, numbers)   the steering wheel and the path: { curvature (1 / metres, + to the
//                                                      right), front (the front wheels, radians), sliding }
//   front_most(speed, numbers)                         how far the front wheels go at this speed with the wheel full over, radians
//   still_turns(speed, wheel, numbers)                 the degrees the car turns on once its wheel (degrees) is let go, until
//                                                      that is straight
//   body_step(car, pushed, sideways, delta, numbers)   the body's dip and lean (pushed, sideways: metres a second a second)
// Each writes into car, which holds: speed (metres a second), engine, engine_since, turns, gear, gear_number, gear_since,
// switched (the gear that is chosen; gear: the one that is in), gas, brake, temperature, fuel, wheel (degrees), dip, dip_speed, lean, lean_speed
export const GRAVITY = 9.81
export const WHEELBASE = 2.7

const RATIOS = [4.7, 3.13, 2.1, 1.67, 1.29, 1.0, 0.84]
const REVERSE_RATIO = 3.5
const FINAL_DRIVE = 3.3
const TYRE_RADIUS = 0.32
const THROUGH = 0.9
// the driven wheels spin past this (metres a second a second)
const TRACTION = 4.0
const ROLLING = 0.013
// half the air's density times the drag area
const DRAG = 0.4
const AIR_DEGREES = 18
const WARM_DEGREES = 90
// a gear goes in below this speed (metres a second); a car that rolls faster the other way is braked for it so hard (metres a second a
// second): from 50 km/h it stands after three seconds
export const STILL = 0.6
const CHANGE_BRAKE = 4.5
// up a slope the car pulls away as on a flat street, up to this speed (metres a second); from there the help fades, gone at twice the
// speed. Without it D stood still on a street that rises 7 in 100, and a fifth of the gas gave a walk (Vasby, 2026-12-24)
const HILL_HELP = 7

export function car_start() {
	return { speed: 0, engine: "off", engine_since: 0, turns: 0, gear: "P", gear_number: 1, gear_since: 9, switched: "P", gas: 0, brake: 0, temperature: AIR_DEGREES, fuel: 0.7, wheel: 0, dip: 0, dip_speed: 0, lean: 0, lean_speed: 0 }
}

// the engine's turns a minute that the wheels give it in a gear
function geared_turns(speed, ratio) {
	return Math.abs(speed) / TYRE_RADIUS * ratio * FINAL_DRIVE * 60 / (2 * Math.PI)
}

function idle_turns(car, numbers) {
	const cold = Math.max(0, Math.min(1, (60 - car.temperature) / 42))
	return numbers.idle_turns + numbers.cold_turns * cold
}

// the most torque at these turns: it builds up from idle, holds, and then the power limits it
function torque_at(turns, numbers) {
	const built = numbers.torque * Math.min(1, 0.65 + 0.35 * (turns - 800) / 900)
	const powered = numbers.power * 1000 / Math.max(1, turns * 2 * Math.PI / 60)
	return Math.min(built, powered)
}

function ratio_now(car) {
	return car.gear === "R" ? REVERSE_RATIO : RATIOS[car.gear_number - 1]
}

// the start button: off to starting, running or starting to off
function press_start(car, events) {
	if (car.engine === "off") {
		car.engine = "starting"
		car.engine_since = 0
		events.push("start")
	} else {
		car.engine = "off"
		car.engine_since = 0
		events.push("stop")
	}
}

// P, R or D as the driver chose; without the engine the car stands in P. What is chosen always happens: a car that rolls the other way
// is braked to a stop first (held_back), then the gear goes in. Until 2026-12-23 it waited for the driver to brake, and as D creeps
// by itself R never came: the car went forwards with R lit
function choose_gear(car, driver, events) {
	const still = Math.abs(car.speed) < STILL
	const its_way = driver.gear === "D" && car.speed > 0 || driver.gear === "R" && car.speed < 0
	car.switched = driver.gear
	if (car.engine === "running") {
		if (car.gear !== driver.gear && (still || its_way)) {
			car.gear = driver.gear
			car.gear_number = 1
			events.push("gear")
		}
	} else if (car.engine === "off" && still) {
		car.gear = "P"
		car.gear_number = 1
	}
}

// another gear is chosen than the one that is in
function changing(car) {
	return car.engine === "running" && car.switched !== car.gear
}

// the automatic's choice: it shifts later the more gas, and never into a gear it would at once leave
function shift(car, numbers, events) {
	if (car.gear === "D" && car.engine === "running" && car.gear_since > 0.6) {
		const up_at = 2000 + (numbers.turns_most - 2200) * car.gas
		const down_at = 1150 + 2200 * car.gas * car.gas
		const turns = geared_turns(car.speed, RATIOS[car.gear_number - 1])
		if (car.gear_number < 7 && turns > up_at) {
			car.gear_number += 1
			car.gear_since = 0
			events.push("shift")
		} else if (car.gear_number > 1 && turns < down_at && geared_turns(car.speed, RATIOS[car.gear_number - 2]) < up_at - 500) {
			car.gear_number -= 1
			car.gear_since = 0
			events.push("shift")
		}
	}
}

// where the needle goes: idle, the wheels, or the converter letting the engine run ahead of them
function follow_turns(car, delta, numbers, events) {
	let wanted = 0
	let seconds = 0.12
	if (car.engine === "starting") {
		wanted = 230 + 40 * Math.sin(car.engine_since * 40)
		seconds = 0.05
		if (car.engine_since >= numbers.starter_seconds) {
			car.engine = "running"
			car.turns = idle_turns(car, numbers) + 600
			events.push("running")
		}
	}
	if (car.engine === "running") {
		const idle = idle_turns(car, numbers)
		if (car.gear === "P") {
			wanted = idle + car.gas * (4000 - idle)
		} else {
			const converter = idle + car.gas * 1900 * Math.max(0, 1 - Math.abs(car.speed) / 14)
			wanted = Math.min(numbers.turns_most, Math.max(converter, geared_turns(car.speed, ratio_now(car))))
		}
		seconds = car.engine_since < 1.5 ? 0.5 : 0.1
	}
	if (car.engine === "off") {
		seconds = 0.25
	}
	car.turns += (wanted - car.turns) * (1 - Math.exp(-delta / seconds))
	if (car.turns < 1) {
		car.turns = 0
	}
}

function warm_and_drink(car, delta, numbers) {
	if (car.engine === "running") {
		const moving = Math.abs(car.speed) > 1 ? 1 : 0.4
		car.temperature = Math.min(WARM_DEGREES, car.temperature + (WARM_DEGREES - AIR_DEGREES) / numbers.warm_seconds * moving * delta)
		const power = car.gas * torque_at(car.turns, numbers) * car.turns * 2 * Math.PI / 60 / 1000
		// litres: idling, and a third of a litre for each kilowatt hour the engine gives
		car.fuel = Math.max(0, car.fuel - (0.00022 + power * 0.00009) * delta / numbers.tank)
	} else {
		car.temperature = Math.max(AIR_DEGREES, car.temperature - 0.02 * delta)
	}
}

export function engine_step(car, driver, delta, numbers, events) {
	car.engine_since += delta
	car.gear_since += delta
	// the pedals' own travel
	car.gas += (driver.gas - car.gas) * (1 - Math.exp(-delta / 0.12))
	car.brake += (driver.brake - car.brake) * (1 - Math.exp(-delta / 0.08))
	if (driver.start) {
		press_start(car, events)
	}
	choose_gear(car, driver, events)
	shift(car, numbers, events)
	follow_turns(car, delta, numbers, events)
	warm_and_drink(car, delta, numbers)
}

// what turns the wheels, metres a second a second, + forwards
function drive_push(car, numbers) {
	let push = 0
	if (car.engine === "running" && car.gear !== "P" && !changing(car)) {
		const way = car.gear === "R" ? -1 : 1
		const through = ratio_now(car) * FINAL_DRIVE * THROUGH / TYRE_RADIUS / numbers.mass
		const forwards = car.speed * way
		const creep = Math.max(0, Math.min(0.9, (numbers.creep_speed / 3.6 - forwards) * 0.9))
		// the gearbox lets go for a moment while it shifts
		const engaged = car.gear_since < 0.25 ? 0.5 : 1
		let driven = Math.min(TRACTION, car.gas * torque_at(car.turns, numbers) * through * engaged)
		if (car.turns >= numbers.turns_most - 50 || (car.gear === "R" && forwards > numbers.reverse_most / 3.6)) {
			driven = 0
		}
		push = way * Math.max(driven, creep)
	}
	return push
}

// what the slope takes from the car, metres a second a second, + forwards: up the hill it is helped
function slope_pull(car, slope) {
	const pull = -GRAVITY * Math.sin(slope)
	const drives = car.engine === "running" && car.gear !== "P" && !changing(car)
	const uphill = car.gear === "R" ? pull > 0 : pull < 0
	const help = drives && uphill ? Math.max(0, Math.min(1, 2 - Math.abs(car.speed) / HILL_HELP)) : 0
	return pull * (1 - help)
}

// what holds the car back whichever way it goes, metres a second a second
function held_back(car, grip, numbers) {
	const rolling = ROLLING * GRAVITY
	const air = DRAG * car.speed * car.speed / numbers.mass
	const asked = Math.max(Math.pow(car.brake, numbers.brake_curve) * numbers.brake_full * GRAVITY, changing(car) ? CHANGE_BRAKE : 0)
	const braking = Math.min(asked, grip * numbers.brake_full / numbers.grip * GRAVITY)
	let engine = 0
	if (car.engine === "running" && car.gear !== "P" && Math.abs(car.speed) > numbers.creep_speed / 3.6) {
		const closed = Math.max(0, 1 - car.gas * 5)
		engine = closed * (15 + car.turns * 0.012) * ratio_now(car) * FINAL_DRIVE / TYRE_RADIUS / numbers.mass
	}
	// in P the gearbox is locked
	const locked = car.gear === "P" ? 0.6 * GRAVITY : 0
	return rolling + air + braking + engine + locked
}

export function speed_step(car, slope, grip, delta, numbers) {
	const pushed = car.speed + (drive_push(car, numbers) + slope_pull(car, slope)) * delta
	const held = held_back(car, grip, numbers) * delta
	// brakes and friction only take speed away, never turn it round
	const speed = Math.abs(pushed) <= held ? 0 : pushed - Math.sign(pushed) * held
	// D goes forwards alone and R backwards alone: on a slope the car is held, as a modern one is
	const wrong_way = car.engine === "running" && !changing(car) && (car.gear === "D" && speed < 0 || car.gear === "R" && speed > 0)
	return wrong_way ? 0 : speed
}

export function still_turns(speed, wheel, numbers) {
	const seconds = Math.abs(wheel) / numbers.hands_speed + numbers.wheel_smooth
	return speed * Math.tan(wheel / numbers.steering_ratio * Math.PI / 180) / WHEELBASE * seconds / 2 * 180 / Math.PI
}

// hands full over give what dry tyres just hold at this speed, at most the lock
export function front_most(speed, numbers) {
	return Math.min(numbers.lock * Math.PI / 180, Math.atan(WHEELBASE * numbers.grip * GRAVITY / Math.max(0.01, speed * speed)))
}

// helped: how much the car's way is bent beside what the player steers, 1 / metres (lane_help.js, way_ahead.js)
export function steer_step(car, driver, helped, grip, delta, numbers) {
	const speed = Math.max(0.1, Math.abs(car.speed))
	const most = front_most(speed, numbers)
	const wanted = (driver.wheel * most + Math.atan(helped * WHEELBASE)) * 180 / Math.PI * numbers.steering_ratio
	const step = numbers.hands_speed * delta
	car.wheel += Math.max(-step, Math.min(step, wanted - car.wheel))
	const front = Math.max(-most, Math.min(most, car.wheel / numbers.steering_ratio * Math.PI / 180))
	const asked = Math.tan(front) / WHEELBASE
	const holds = grip * GRAVITY / (speed * speed)
	const sliding = Math.abs(asked) > holds * 1.03
	return { curvature: sliding ? Math.sign(asked) * holds : asked, front, sliding }
}

// one side of the body on its spring
function spring(at, speed, wanted, delta, numbers) {
	const stiff = 2 * Math.PI * numbers.spring
	const faster = speed + (stiff * stiff * (wanted - at) - 2 * numbers.damping * stiff * speed) * delta
	return { at: at + faster * delta, speed: faster }
}

export function body_step(car, pushed, sideways, delta, numbers) {
	const dip = spring(car.dip, car.dip_speed, pushed / GRAVITY * numbers.dip, delta, numbers)
	const lean = spring(car.lean, car.lean_speed, -sideways / GRAVITY * numbers.lean_body, delta, numbers)
	car.dip = dip.at
	car.dip_speed = dip.speed
	car.lean = lean.at
	car.lean_speed = lean.speed
}
