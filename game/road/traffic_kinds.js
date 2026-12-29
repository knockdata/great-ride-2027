// game/road/traffic_kinds.js — the vehicles of each country (1223-6, 1223-7), as city/traffic_vehicles.py and models/china_vehicles.py
// make them.
//
//   kinds_of(country, buses)  "Sweden" or "China"; buses: the city's two bus colours (a short bus's, a long one's) as
//                         assets/cities.json names them, left out Stockholm's red and blue: [{ part (the model's name), long, wide, front, back (metres from its ends to its
//                         axles), share, broad, roomy, eager, gentle, colours, stops }]
//   riders_of(country)    who rides at the street's edge there: bicycles, electric scooters, mopeds, and those of them who bring food
//   TRAM                  the same of a tram, which runs on its own rails (only where the map has some)
//   TRAM_COLOURS          Stockholm's trams' two colours: the body; its roof's edge and its foot. A city with others names them
//                         in assets/cities.json
//
// share: how many of a hundred; broad: it needs a wide way; roomy: it goes elsewhere only when it must; eager, gentle: how it pulls
// away and brakes, metres a second squared; colours: [colour, share]; stops: people wait for it at the stops
const CAR_COLOURS = [["#17181a", 20], ["#3a3d42", 20], ["#6a6f75", 16], ["#e2e3e0", 18], ["#a9adb1", 15], ["#1f2f52", 7], ["#8e1d1b", 2], ["#d99a14", 1], ["#2c7aa8", 1]]
const TAXI_COLOURS = [["#17181a", 8], ["#e2e3e0", 1], ["#a9adb1", 1]]
const VAN_COLOURS = [["#e2e3e0", 6], ["#a9adb1", 2], ["#3a3d42", 1]]
const LORRY_COLOURS = [["#e2e3e0", 5], ["#1f4a7a", 2], ["#8e1d1b", 2], ["#3f5c42", 1]]
const CAR = { front: 0.95, back: 1.0, broad: false, eager: 1.6, gentle: 1.9, colours: CAR_COLOURS }
const LARGE = { broad: true, eager: 0.95, gentle: 1.5 }
const SWEDEN = [
	{ ...CAR, part: "traffic estate", long: 4.76, wide: 1.85, share: 21 },
	{ ...CAR, part: "traffic suv", long: 4.71, wide: 1.9, share: 15 },
	{ ...CAR, part: "traffic crossover", long: 4.75, wide: 1.92, share: 11 },
	{ ...CAR, part: "traffic hatchback", long: 4.28, wide: 1.79, share: 13 },
	{ ...CAR, part: "traffic electric hatchback", long: 4.23, wide: 1.84, share: 8 },
	{ ...CAR, part: "traffic sedan", long: 4.69, wide: 1.85, share: 9 },
	{ ...CAR, part: "traffic taxi", long: 4.76, wide: 1.85, share: 3, colours: TAXI_COLOURS },
	{ ...CAR, part: "traffic tall taxi", long: 4.71, wide: 1.9, share: 2, colours: TAXI_COLOURS },
	{ ...CAR, part: "traffic low van", long: 4.9, wide: 1.9, share: 4, colours: VAN_COLOURS, eager: 1.3 },
	{ ...CAR, part: "traffic van", long: 5.93, wide: 2.02, share: 5, roomy: true, colours: VAN_COLOURS, eager: 1.2, front: 1.0, back: 1.2 },
	{ ...LARGE, part: "traffic lorry", long: 8, wide: 2.55, share: 3, colours: LORRY_COLOURS, front: 1.3, back: 1.9 },
	{ ...LARGE, part: "traffic bus", long: 12, wide: 2.55, share: 10, colours: [["#b0191f", 1]], front: 2.7, back: 3.3, stops: true },
	{ ...LARGE, part: "traffic long bus", long: 18, wide: 2.55, share: 5, colours: [["#1f62b0", 1]], front: 2.7, back: 4.0, stops: true },
]

const CHINA_CAR_COLOURS = [["#eceeee", 40], ["#17181a", 17], ["#5a5e63", 16], ["#b4b8bc", 11], ["#1f3f6e", 7], ["#9c201c", 5], ["#3f7a66", 2], ["#c9b48a", 2]]
const CHINA_CAR = { ...CAR, colours: CHINA_CAR_COLOURS }
const CHINA = [
	{ ...CHINA_CAR, part: "traffic china sedan", long: 4.69, wide: 1.85, front: 0.85, back: 0.96, share: 14 },
	{ ...CHINA_CAR, part: "traffic china electric sedan", long: 4.75, wide: 1.88, front: 0.85, back: 1.02, share: 11 },
	{ ...CHINA_CAR, part: "traffic china crossover", long: 4.55, wide: 1.86, front: 0.9, back: 0.95, share: 15 },
	{ ...CHINA_CAR, part: "traffic china suv", long: 4.78, wide: 1.92, front: 0.91, back: 1.0, share: 11 },
	{ ...CHINA_CAR, part: "traffic china hatchback", long: 4.23, wide: 1.84, front: 0.79, back: 0.79, share: 7 },
	{ ...CHINA_CAR, part: "traffic china mini", long: 3.1, wide: 1.5, front: 0.57, back: 0.59, share: 5 },
	{ ...CAR, part: "traffic china taxi", long: 4.69, wide: 1.83, front: 0.85, back: 0.96, share: 20, colours: [["#f2c200", 1]] },
	{ ...CAR, part: "traffic china lorry", long: 5.2, wide: 2.0, front: 0.65, back: 1.0, share: 5, roomy: true, eager: 1.2, colours: [["#1f56b5", 4], ["#dfe3e6", 1]] },
	{ ...LARGE, part: "traffic china sanitation", long: 6.4, wide: 2.3, front: 0.76, back: 1.1, share: 1, colours: [["#9cc9a4", 1], ["#a6cdac", 1]] },
	{ ...LARGE, part: "traffic china bus", long: 10.5, wide: 2.5, front: 2.4, back: 2.95, share: 9, colours: [["#c3d63c", 5], ["#4aa3c4", 3], ["#ef9b0f", 2]], stops: true },
	{ ...LARGE, part: "traffic china double decker", long: 11.0, wide: 2.5, front: 2.2, back: 2.6, share: 1, colours: [["#b3231c", 1]], stops: true },
]

// who rides at the street's edge (tools/city/people/people_street.py): rides: metres a second, from and to; pedals: a bicycle,
// whose wheels and legs turn as it goes; wears: the four colours of its model, each one of a list: the jacket (and a food bag or its
// box), the trousers, the hair or the helmet, the paint. A food bag has no name on it
const JACKETS = ["#2b2d33", "#4a5a6b", "#6b6f58", "#27324a", "#8a3b32", "#c9a23c", "#39463a", "#b8b2a4"]
const TROUSERS = ["#1f2023", "#27324a", "#3b3f4a", "#5a5347"]
const HAIRS = ["#1d1a18", "#3a2c22", "#6a5236", "#b9925a"]
const FRAMES = ["#1d1f22", "#2f4f6b", "#6e2f2c", "#d6d3c8", "#3f5c42", "#8a8d90"]
const FOOD_BAGS = ["#d1447c", "#12a7a0", "#e8762c", "#2f7d4f"]
const CHINA_FOOD = ["#f2bd1d", "#f2bd1d", "#1f7fd6", "#e2622a"]
const HIRED = ["#e4572e", "#3fae5a", "#17a3a0", "#f0d23c"]
const BICYCLE = { long: 1.74, wide: 0.7, front: 0.34, back: 0.35, eager: 0.9, gentle: 1.6, pedals: true, rides: [3.8, 6.2], wears: [JACKETS, TROUSERS, HAIRS, FRAMES] }
const SCOOTER = { long: 1.3, wide: 0.62, front: 0.13, back: 0.15, eager: 1.1, gentle: 1.7, rides: [4.4, 5.5], wears: [JACKETS, TROUSERS, HAIRS, HIRED] }
const MOPED = { long: 1.86, wide: 0.75, front: 0.24, back: 0.38, eager: 1.5, gentle: 1.9, rides: [8, 11.5], wears: [JACKETS, TROUSERS, HAIRS, FRAMES] }
// a model that a city's pack has when it has all of them
export const RIDER_MODEL = "person walk cycle 1"
const SWEDEN_RIDERS = [
	{ ...BICYCLE, part: "person walk cycle 1", share: 24, rides: [5, 7.2] },
	{ ...BICYCLE, part: "person walk cycle 2", share: 16, rides: [3.8, 5] },
	{ ...BICYCLE, part: "person walk cycle 3", share: 14 },
	{ ...BICYCLE, part: "person walk cycle delivery", share: 18, rides: [5, 6.8], wears: [FOOD_BAGS, TROUSERS, HAIRS, FRAMES] },
	{ ...SCOOTER, part: "traffic scooter rider 1", share: 10 },
	{ ...SCOOTER, part: "traffic scooter rider 2", share: 8 },
	{ ...MOPED, part: "traffic moped delivery", share: 7, wears: [FOOD_BAGS, TROUSERS, HAIRS, FRAMES] },
	{ ...MOPED, part: "traffic moped", share: 3 },
]
const CHINA_RIDERS = [
	{ ...MOPED, part: "traffic moped delivery", share: 46, wears: [CHINA_FOOD, TROUSERS, HAIRS, FRAMES] },
	{ ...MOPED, part: "traffic moped", share: 44 },
	{ ...BICYCLE, part: "person walk cycle 3", share: 6 },
	{ ...BICYCLE, part: "person walk cycle 1", share: 4 },
]

export function riders_of(country) {
	return country === "China" ? CHINA_RIDERS : SWEDEN_RIDERS
}

export const TRAM_COLOURS = ["#1765ad", "#1765ad"]
export const TRAM = { ...LARGE, part: "traffic tram", long: 30, wide: 2.65, share: 0, front: 5, back: 5, eager: 0.9, gentle: 1.1, stops: true }

// the parts a city paints in its own colours, in the order of its two
const BUSES = ["traffic bus", "traffic long bus"]

function in_city_colour(kind, buses) {
	const number = BUSES.indexOf(kind.part)
	return number < 0 ? kind : { ...kind, colours: [[buses[number], 1]] }
}

export function kinds_of(country, buses) {
	const kinds = country === "China" ? CHINA : SWEDEN
	return buses === undefined ? kinds : kinds.map((kind) => in_city_colour(kind, buses))
}
