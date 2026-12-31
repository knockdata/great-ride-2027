// game/drive/seat_shader.js — the WGSL the driver's seat is drawn with (1223-6), through lib/ui/gpu.h. All in car space
// (seat_model.js), so the light and the shadows go round the car as it turns:
//
//   CABIN     the inside: its plastic, cloth, leather, metal, the mirrors; the sun comes in only through the windows
//   OUTSIDE   what of the car is seen through the glass: bonnet, door mirrors, wipers; drawn into the picture of the city
//   BACKDROP  that picture behind all of it
//   GLASS     the windscreen: the dashboard's soft reflection over the picture
//   PANES     the side windows
//   SEAL      the glass's black edge along the pillars: a narrow strip, half of the light comes through it
//   MASK      hidden behind the dashboard: keeps the city's pixels there from being worked out
//
// Its numbers are filled in by scene.js seat_uniforms.
const SEAT = `
struct Seat {
	// car space to the screen
	view: mat4x4f,
	// a part's own space to car space (the wheel, a stalk)
	part: mat4x4f,
	// car space to the city's shadow map round the car
	shadow: mat4x4f,
	// xyz towards the sun, w how much of it comes through
	sun: vec4f,
	// rgb the sun's light, w the exposure
	sun_light: vec4f,
	// rgb the light in the air of the street, w the time
	air: vec4f,
	// xyz the driver's eyes
	eye: vec4f,
	// xyz up in the world, w one texel of the shadow map
	up: vec4f,
	// the picture's width and height; z w half the angle the mirrors' picture sees, as a tangent, across and up
	size: vec4f,
	// a wiper: its middle's x and up on the glass, its angle (radians), how fast the car is (0 to 1)
	wiper: vec4f,
}
@group(0) @binding(0) var<uniform> seat: Seat;
`

// the windscreen's measures (make_seat.py GLASS): its foot and head (y, z), how much it bends, half its width there
const GLASS_PLACE = `
const GLASS_LONG = 0.79431;
fn glass_place(at: vec2f) -> vec3f {
	let share = at.y / GLASS_LONG;
	return vec3f(at.x, 0.965 + 0.375 * share, -1.06 + 0.70 * share + 0.27 * at.x * at.x);
}
// out of the car
fn glass_normal(at: vec2f) -> vec3f {
	let across = vec3f(1.0, 0.0, 0.54 * at.x);
	let along = vec3f(0.0, 0.47211, 0.88128);
	return normalize(cross(along, across));
}
`

const COLOURS = `
fn linear_of(color: vec3f) -> vec3f {
	return select(pow((color + vec3f(0.055)) / 1.055, vec3f(2.4)), color / 12.92, color <= vec3f(0.04045));
}
fn screen_of(color: vec3f) -> vec3f {
	let held = clamp(color, vec3f(0.0), vec3f(1.0));
	return select(1.055 * pow(held, vec3f(0.41666667)) - vec3f(0.055), held * 12.92, held <= vec3f(0.0031308));
}
// the city's own curve (game/city/city_shader.js toned): bright light bends towards white
fn toned(light: vec3f) -> vec3f {
	let peak = max(max(light.r, max(light.g, light.b)), 0.0001);
	let over = max(peak, 0.76);
	let bent = 1.0 - 0.0576 / (over - 0.52);
	let white = 1.0 - 1.0 / (0.15 * (over - bent) + 1.0);
	return select(light, mix(light * (bent / peak), vec3f(bent), white), peak > 0.76);
}
fn dither(pixel: vec2f) -> f32 {
	return fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
}
fn to_screen(light: vec3f, pixel: vec2f) -> vec4f {
	return vec4f(screen_of(toned(light * seat.sun_light.w)) + vec3f((dither(pixel) - 0.5) / 255.0), 1.0);
}
fn chance(cell: vec2f) -> vec2f {
	let mixed = fract(vec3f(cell.x, cell.y, cell.x) * vec3f(0.1031, 0.1030, 0.0973));
	let more = mixed + vec3f(dot(mixed, mixed.yzx + vec3f(33.33)));
	return fract((more.xx + more.yz) * more.zy);
}
fn hills(at: vec2f) -> f32 {
	let cell = floor(at);
	let inside = at - cell;
	let eased = inside * inside * (vec2f(3.0) - 2.0 * inside);
	return mix(mix(chance(cell).x, chance(cell + vec2f(1.0, 0.0)).x, eased.x), mix(chance(cell + vec2f(0.0, 1.0)).x, chance(cell + vec2f(1.0, 1.0)).x, eased.x), eased.y);
}
`

// what light does in and round the car
const LIGHT = `
// 1 where at is between low and high, soft over the width given
fn between(at: f32, low: f32, high: f32, soft: f32) -> f32 {
	return smoothstep(low - soft, low + soft, at) * (1.0 - smoothstep(high - soft, high + soft, at));
}

// how much of a ray from a place in the car leaves it through a window: the windscreen, the side windows, the back's
fn through_windows(start: vec3f, way: vec3f, soft: f32) -> f32 {
	var open = 0.0;
	// the windscreen's plane, by its foot and head
	let facing = dot(way, vec3f(0.0, 0.88128, -0.47211));
	if (facing > 0.001) {
		let bend = 0.09;
		let far = dot(vec3f(0.0, 0.965, -1.06 + bend) - start, vec3f(0.0, 0.88128, -0.47211)) / facing;
		let there = start + way * far;
		let share = (there.y - 0.965) / 0.375;
		if (far > 0.0) {
			open = max(open, between(share, 0.02, 0.93, soft * 2.0) * between(abs(there.x), -1.0, 0.70 - 0.14 * share, soft));
		}
	}
	// the side the ray goes to
	if (abs(way.x) > 0.001) {
		let side = sign(way.x);
		let far = (0.70 * side - start.x) / way.x;
		let there = start + way * far;
		let front = -0.72 + 0.9 * max(there.y - 1.08, 0.0);
		let windows = between(there.z, front, 0.33, soft) + between(there.z, 0.44, 1.18, soft);
		if (far > 0.0) {
			open = max(open, windows * between(there.y, 0.985, 1.325, soft));
		}
	}
	if (way.z > 0.001) {
		let there = start + way * (1.55 - start.z) / way.z;
		open = max(open, between(there.y, 0.97, 1.32, soft) * between(abs(there.x), -1.0, 0.56, soft));
	}
	return open;
}

// how much of the sun reaches the car here past the houses and trees
fn city_sun(place: vec3f) -> f32 {
	let there = seat.shadow * vec4f(place + seat.sun.xyz * 0.15, 1.0);
	let at = vec2f(0.5 + 0.5 * there.x, 0.5 - 0.5 * there.y);
	let step = seat.up.w * 1.4;
	var share = 0.0;
	share += textureSampleCompareLevel(shadow_map, shadow_sampler, at + vec2f(-0.5, -0.5) * step, there.z);
	share += textureSampleCompareLevel(shadow_map, shadow_sampler, at + vec2f(0.5, -0.5) * step, there.z);
	share += textureSampleCompareLevel(shadow_map, shadow_sampler, at + vec2f(-0.5, 0.5) * step, there.z);
	share += textureSampleCompareLevel(shadow_map, shadow_sampler, at + vec2f(0.5, 0.5) * step, there.z);
	return 0.25 * share * seat.sun.w;
}

// what the car's smooth faces mirror: the sky over the street, the houses' fronts, the street
fn round_about(way: vec3f) -> vec3f {
	let up = dot(way, seat.up.xyz);
	let sky = seat.air.rgb * mix(vec3f(1.9, 2.05, 2.2), vec3f(0.8, 1.15, 1.8), sqrt(clamp(up, 0.0, 1.0)));
	let fronts = seat.air.rgb * vec3f(0.62, 0.54, 0.45);
	let street = seat.air.rgb * vec3f(0.36, 0.35, 0.34);
	return mix(street, mix(fronts, sky, smoothstep(0.28, 0.5, up)), smoothstep(-0.06, 0.03, up));
}
`

const CORNER = `
struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) normal: vec3f,
	@location(2) uv: vec2f,
	// how much daylight reaches it
	@location(3) daylight: f32,
	@location(4) @interpolate(flat) material: u32,
}

@vertex fn seat_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) made: vec2f) -> Corner {
	let there = seat.part * vec4f(position, 1.0);
	var corner: Corner;
	corner.position = seat.view * there;
	corner.place = there.xyz;
	corner.normal = (seat.part * vec4f(normal, 0.0)).xyz;
	corner.uv = uv;
	corner.daylight = made.y;
	corner.material = u32(made.x + 0.5);
	return corner;
}
`

// the materials in make_seat.py's order: rgb its colour, w how smooth it is; and how much it mirrors head on
const MATERIALS = `
struct Made {
	color: vec3f,
	gloss: f32,
	mirror: f32,
	normal: vec3f,
}

// the amber line round a stalk's handle, where its side turns away from the eyes; as bright by night as by day
fn handle_edge(material: u32, facing: f32) -> vec3f {
	return select(vec3f(0.0), vec3f(1.0, 0.42, 0.06) * smoothstep(0.50, 0.25, facing) / seat.sun_light.w, material == 15u);
}
fn made_of(material: u32, uv: vec2f, normal: vec3f, pixel: f32) -> Made {
	var made = Made(vec3f(0.046, 0.046, 0.047), 0.30, 0.035, normal);
	// a fine pattern shows only while it is larger than a pixel
	let fine = clamp(1.7 - pixel / 0.0009, 0.0, 1.0);
	switch (material) {
		case 0u: {
			// soft plastic with a leathery grain
			let at = uv * 560.0;
			let grain = vec2f(hills(at) - hills(at + vec2f(0.5, 0.0)), hills(at) - hills(at + vec2f(0.0, 0.5)));
			made.normal = normalize(normal + vec3f(grain.x, grain.x * 0.3 + grain.y, grain.y) * 0.30 * fine);
			made.color *= 0.96 + 0.08 * hills(uv * 60.0);
		}
		case 1u: {
			made = Made(vec3f(0.006, 0.006, 0.007), 0.95, 0.045, normal);
		}
		case 2u: {
			let brushed = hills(vec2f(uv.x * 40.0, uv.y * 2600.0));
			made = Made(vec3f(0.34, 0.345, 0.35) * (0.92 + 0.16 * brushed * fine), 0.7, 0.55, normal);
		}
		case 3u: {
			let woven = hills(uv * 900.0);
			made = Made(vec3f(0.33, 0.325, 0.31) * (0.94 + 0.12 * mix(0.5, woven, fine)), 0.05, 0.02, normal);
		}
		case 4u: {
			let at = uv * 700.0;
			let grain = vec2f(hills(at) - hills(at + vec2f(0.6, 0.0)), hills(at) - hills(at + vec2f(0.0, 0.6)));
			made = Made(vec3f(0.034, 0.033, 0.033), 0.42, 0.04, normalize(normal + vec3f(grain.x, grain.y, grain.x) * 0.22 * fine));
		}
		case 5u: {
			let woven = 0.5 + 0.5 * sin(uv.x * 3600.0) * sin(uv.y * 3600.0);
			let stripe = smoothstep(0.35, 0.45, abs(fract(uv.x * 16.0) - 0.5));
			made = Made(mix(vec3f(0.050, 0.052, 0.057), vec3f(0.036, 0.037, 0.040), stripe) * (0.8 + 0.4 * mix(0.5, woven, fine)), 0.05, 0.02, normal);
		}
		case 6u: {
			// the car's blue under clear lacquer (vinge.py)
			made = Made(vec3f(0.002, 0.181, 0.617), 0.97, 0.05, normal);
		}
		case 7u: {
			made = Made(vec3f(0.012, 0.012, 0.013), 0.25, 0.03, normal);
		}
		case 10u: {
			made = Made(vec3f(0.018, 0.018, 0.019), 0.3, 0.035, normal);
		}
		case 11u: {
			made = Made(vec3f(0.004, 0.0045, 0.0055), 0.9, 0.02, normal);
		}
		case 12u: {
			made = Made(vec3f(0.017, 0.0175, 0.019), 0.5, 0.04, normal);
		}
		case 13u: {
			made = Made(vec3f(0.55, 0.55, 0.52), 0.6, 0.04, normal);
		}
		case 14u: {
			// the seal and the panel under the windscreen: dull black, dark in full sun too
			made = Made(vec3f(0.0035, 0.0035, 0.004), 0.0, 0.0015, normal);
		}
		case 15u: {
			// a stalk's handle: brown, its edge amber (cabin_fragment)
			made = Made(vec3f(0.115, 0.062, 0.016), 0.4, 0.04, normal);
		}
		default: {
		}
	}
	return made;
}

// the sun's own shine on a face
fn shine(made: Made, to_eye: vec3f) -> f32 {
	let sharp = exp2(1.0 + 9.0 * made.gloss);
	let halfway = normalize(to_eye + seat.sun.xyz);
	return made.mirror * (sharp + 8.0) * 0.125 * pow(max(dot(made.normal, halfway), 0.0), sharp);
}
`

const MAPS = `
@group(0) @binding(1) var shadow_map: texture_depth_2d;
@group(0) @binding(2) var behind: texture_2d<f32>;
@group(0) @binding(3) var shadow_sampler: sampler_comparison;
@group(0) @binding(4) var picture_sampler: sampler;
`

// what a mirror shows that way (car space, backwards is +z), from the picture of the city behind the car
const BEHIND = `
// the way a mirror sends the eyes on. A driver who sits higher has turned the mirrors up, so they see the same street behind
fn way_behind(place: vec3f, normal: vec3f) -> vec3f {
	return reflect(normalize(place - seat.eye.xyz), normal);
}

fn seen_behind(way: vec3f) -> vec3f {
	let back = max(way.z, 0.05);
	// that picture looks backwards, already left for right as a mirror shows it
	let at = vec2f(way.x / back / seat.size.z, way.y / back / seat.size.w);
	return linear_of(textureSampleLevel(behind, picture_sampler, clamp(vec2f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y), vec2f(0.002), vec2f(0.998)), 0.0).rgb);
}
`

export const CABIN_SHADER = SEAT + MAPS + COLOURS + LIGHT + CORNER + MATERIALS + BEHIND + `
@fragment fn cabin_fragment(corner: Corner) -> @location(0) vec4f {
	let to_eye = normalize(seat.eye.xyz - corner.place);
	var normal = normalize(corner.normal);
	// before any branch, as a browser asks
	let pixel = length(fwidth(corner.uv)) * 0.7;
	if (corner.material == 8u) {
		// the middle mirror: the city through the back window, round it the dark of the car's own back
		let way = way_behind(corner.place, normal);
		let there = corner.place + way * (1.53 - corner.place.z) / max(way.z, 0.05);
		let window = between(there.y, 0.985, 1.325, 0.006) * between(abs(there.x), -1.0, 0.565 - 0.25 * (there.y - 0.97), 0.006);
		// the headrests of the back seat stand before it
		let rest = corner.place + way * (1.10 - corner.place.z) / max(way.z, 0.05);
		var heads = 1.0;
		for (var seat_number = -1; seat_number < 2; seat_number += 1) {
			let away = vec2f(rest.x - 0.40 * f32(seat_number), rest.y - 0.99);
			heads *= smoothstep(0.0, 0.006, length(max(abs(away) - vec2f(0.085, 0.045), vec2f(0.0))) - 0.03);
		}
		let dark = seat.air.rgb * (0.02 + 0.05 * smoothstep(1.32, 1.36, there.y)) * seat.sun_light.w;
		let inside = mix(dark, seen_behind(way) * 0.86, window * heads);
		// the glass's bevelled edge
		let edge = smoothstep(0.0022, 0.0, 0.028 - abs(corner.uv.y));
		return vec4f(screen_of(inside + edge * vec3f(0.05)), 1.0);
	}
	normal = select(-normal, normal, dot(normal, to_eye) > 0.0);
	let made = made_of(corner.material, corner.uv, normal, pixel);
	let facing = max(dot(made.normal, seat.sun.xyz), 0.0);
	var sun = 0.0;
	if (facing > 0.0) {
		sun = through_windows(corner.place + normal * 0.01, seat.sun.xyz, 0.006) * city_sun(corner.place);
		// what hardly sees the day stands in something's own shadow
		sun *= smoothstep(0.02, 0.12, corner.daylight);
	}
	// what comes in, and what the car's inside sends round once more
	// (the street and the houses send in warmer light than the sky's)
	let around = seat.air.rgb * vec3f(1.12, 1.0, 0.84) * (corner.daylight * 1.7 + 0.05 + 0.03 * max(normal.y, 0.0));
	let way = reflect(-to_eye, made.normal);
	let edge_on = pow(1.0 - clamp(dot(made.normal, to_eye), 0.0, 1.0), 5.0);
	let open = through_windows(corner.place, way, mix(0.16, 0.012, made.gloss)) * smoothstep(0.0, 0.10, corner.daylight);
	let mirrored = mix(seat.air.rgb * 0.02, round_about(way), open) * made.gloss * mix(made.mirror, 0.55 * made.gloss + 0.1, edge_on);
	let light = made.color * (seat.sun_light.rgb * sun * facing + around) + seat.sun_light.rgb * sun * facing * shine(made, to_eye) + mirrored + handle_edge(corner.material, dot(normal, to_eye));
	return to_screen(light, corner.position.xy);
}
`

export const SEAL_SHADER = SEAT + CORNER + `
@fragment fn seal_fragment(corner: Corner) -> @location(0) vec4f {
	return vec4f(vec3f(0.006), 0.5);
}
`

export const OUTSIDE_SHADER = SEAT + MAPS + COLOURS + LIGHT + CORNER + MATERIALS + BEHIND + GLASS_PLACE + `
// a wiper's own space (metres along the blade, across it, off the glass) laid on the bent glass
@vertex fn wiper_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) made: vec2f) -> Corner {
	let along = vec2f(cos(seat.wiper.z), sin(seat.wiper.z));
	let across = vec2f(-along.y, along.x);
	let at = seat.wiper.xy + along * position.x + across * position.y;
	let out = glass_normal(at);
	let there = glass_place(at) + out * position.z;
	let right = normalize(glass_place(at + vec2f(0.01, 0.0)) - glass_place(at));
	let up = cross(out, right);
	var corner: Corner;
	corner.position = seat.view * vec4f(there, 1.0);
	// a blade that comes nearer than the city's picture begins still shows
	corner.position.z = min(corner.position.z, corner.position.w);
	corner.place = there;
	corner.normal = right * (along.x * normal.x + across.x * normal.y) - up * (along.y * normal.x + across.y * normal.y) * sign(dot(up, vec3f(0.0, -1.0, 0.0))) + out * normal.z;
	corner.uv = uv;
	corner.daylight = 0.5;
	corner.material = 7u;
	return corner;
}

@fragment fn outside_fragment(corner: Corner) -> @location(0) vec4f {
	let to_eye = normalize(seat.eye.xyz - corner.place);
	var normal = normalize(corner.normal);
	if (corner.material == 9u) {
		let way = way_behind(corner.place, normal);
		var seen = seen_behind(way) * 0.88;
		// the car's own side along the picture's inner edge
		let side = sign(corner.place.x);
		if (way.x * side < 0.0) {
			let far = (0.815 * side - corner.place.x) / way.x;
			let there = corner.place + way * far;
			let flank = between(there.z, -0.95, 2.15 - 0.4 * abs(there.y - 0.8), 0.02) * between(there.y, 0.30, 0.955, 0.012);
			let window = between(there.z, -0.95, 1.30 - 0.5 * max(there.y - 1.0, 0.0), 0.02) * between(there.y, 0.95, 1.33, 0.012);
			let mirrored = round_about(vec3f(side, 0.25 + 1.6 * (there.y - 0.8), 0.6));
			let paint = vec3f(0.002, 0.181, 0.617) * seat.air.rgb + mirrored * 0.16;
			seen = mix(seen, paint * seat.sun_light.w, flank);
			seen = mix(seen, mirrored * 0.10 * seat.sun_light.w, window);
		}
		return vec4f(screen_of(seen), 1.0);
	}
	normal = select(-normal, normal, dot(normal, to_eye) > 0.0);
	let made = made_of(corner.material, corner.uv, normal, 0.01);
	let facing = max(dot(made.normal, seat.sun.xyz), 0.0);
	let sun = city_sun(corner.place) * step(0.001, facing);
	let up = dot(made.normal, seat.up.xyz);
	let around = seat.air.rgb * clamp(corner.daylight * 1.1, 0.12, 1.0) * mix(0.45, 1.0, clamp(0.5 + 0.5 * up, 0.0, 1.0));
	let way = reflect(-to_eye, made.normal);
	let edge_on = pow(1.0 - clamp(dot(made.normal, to_eye), 0.0, 1.0), 5.0);
	// the fronts of the houses pass over the paint as the car drives
	let mirrored = round_about(way) * made.gloss * mix(made.mirror, 0.75, edge_on);
	let light = made.color * (seat.sun_light.rgb * sun * facing + around) + seat.sun_light.rgb * sun * shine(made, to_eye) * 0.6 + mirrored;
	return to_screen(light, corner.position.xy);
}
`

const WHOLE = `
struct Whole {
	@builtin(position) position: vec4f,
	@location(0) at: vec2f,
}
@vertex fn whole_vertex(@builtin(vertex_index) index: u32) -> Whole {
	let across = select(-1.0, 3.0, index == 1u);
	let high = select(-1.0, 3.0, index == 2u);
	var whole: Whole;
	whole.position = vec4f(across, high, 0.9999, 1.0);
	whole.at = vec2f(0.5 + 0.5 * across, 0.5 - 0.5 * high);
	return whole;
}
`

export const BACKDROP_SHADER = SEAT + WHOLE + `
@group(0) @binding(1) var city: texture_2d<f32>;
@group(0) @binding(2) var picture_sampler: sampler;
@fragment fn backdrop_fragment(whole: Whole) -> @location(0) vec4f {
	return vec4f(textureSampleLevel(city, picture_sampler, whole.at, 0.0).rgb, 1.0);
}
`

const PANE_CORNER = `
struct Pane {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) at: vec2f,
	@location(2) normal: vec3f,
}
`

// the picture behind the glass at a place on the screen, never past its edge
const CITY_AT = `
fn city_at(at: vec2f) -> vec3f {
	return linear_of(textureSampleLevel(city, picture_sampler, clamp(at, vec2f(0.001), vec2f(0.999)), 0.0).rgb);
}
`

export const GLASS_SHADER = SEAT + `
@group(0) @binding(1) var shadow_map: texture_depth_2d;
@group(0) @binding(2) var city: texture_2d<f32>;
@group(0) @binding(3) var shadow_sampler: sampler_comparison;
@group(0) @binding(4) var picture_sampler: sampler;
` + COLOURS + LIGHT + PANE_CORNER + GLASS_PLACE + CITY_AT + `
@vertex fn glass_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) made: vec2f) -> Pane {
	var pane: Pane;
	pane.place = glass_place(position.xy);
	pane.position = seat.view * vec4f(pane.place, 1.0);
	pane.at = position.xy;
	pane.normal = glass_normal(position.xy);
	return pane;
}

@fragment fn glass_fragment(pane: Pane) -> @location(0) vec4f {
	let at = pane.position.xy / seat.size.xy;
	let seen = city_at(at);
	// the dashboard's top stands in the glass, soft and pale: where the eye's ray, thrown back by the glass, meets it
	let way = normalize(pane.place - seat.eye.xyz);
	let back = reflect(way, pane.normal);
	let steep = clamp(abs(dot(way, pane.normal)), 0.0, 1.0);
	let share = 0.045 + 0.85 * pow(1.0 - steep, 5.0);
	var veil = seat.air.rgb * 0.010;
	if (back.y < -0.02) {
		let far = (0.956 - pane.place.y) / back.y;
		let there = pane.place + back * far;
		let on_dash = between(there.z, -1.02 + 0.27 * there.x * there.x, -0.53, 0.02) * between(abs(there.x), -1.0, 0.73, 0.02);
		let sun = through_windows(there + vec3f(0.0, 0.01, 0.0), seat.sun.xyz, 0.01) * city_sun(there) * max(seat.sun.y, 0.0);
		veil += on_dash * vec3f(0.034, 0.035, 0.037) * (seat.sun_light.rgb * sun + seat.air.rgb * 0.45);
	}
	let light = seen * vec3f(0.955, 0.975, 0.965) + veil * share * seat.sun_light.w * 1.6;
	return vec4f(screen_of(light) + vec3f((dither(pane.position.xy) - 0.5) / 255.0), 1.0);
}
`

export const PANES_SHADER = SEAT + `
@group(0) @binding(1) var city: texture_2d<f32>;
@group(0) @binding(2) var picture_sampler: sampler;
` + COLOURS + PANE_CORNER + CITY_AT + `
@vertex fn panes_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) made: vec2f) -> Pane {
	var pane: Pane;
	pane.place = position;
	pane.position = seat.view * vec4f(position, 1.0);
	pane.at = vec2f(position.z, position.y);
	pane.normal = normal;
	return pane;
}

@fragment fn panes_fragment(pane: Pane) -> @location(0) vec4f {
	let at = pane.position.xy / seat.size.xy;
	let seen = city_at(at);
	return vec4f(screen_of(seen * vec3f(0.90, 0.93, 0.92)), 1.0);
}
`

export const MASK_SHADER = SEAT + `
@vertex fn mask_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) uv: vec2f, @location(3) made: vec2f) -> @builtin(position) vec4f {
	let there = seat.view * vec4f(position, 1.0);
	// before all of the city, whose nearest is 1 (city.js nearest_shown)
	return vec4f(there.xy, there.w, there.w);
}
@fragment fn mask_fragment() -> @location(0) vec4f {
	return vec4f(0.02, 0.02, 0.02, 1.0);
}
`
