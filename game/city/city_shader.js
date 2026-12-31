// game/city/city_shader.js — the WGSL the city is drawn with (1223-5), through lib/ui/gpu.h. Its pipelines
// share one light (LIGHT) and one list of materials (MATERIALS):
//
//   FACES    a square's own faces: ground, walls, roofs, corners as they lie in faces.bin
//   PICTURED a building or a row of trees that is a few large faces with a picture, its detail in layers on it (city.js pictured)
//   PARTS    a model placed many times: a window, a door, a lamp, a letter (city_leaves: a tree's, with holes between them)
//   PANES    a window or a door from afar: one flat picture in its hole, frame, bars and glass drawn here
//   SKY      what nothing covers
//   PIECES   what the game stands in the city: gates, coins (x y z, the normal, the colour, the material: ten numbers a corner), and
//            the soft shadow under a bird (blot_fragment)
//   PICTURE  a flat piece that shows an image as it is: a car's mirror
//   UNDER    the shade under a parked car
//   MOVERS   the vehicles that drive (city.js seen.movers): PARTS, their caster and UNDER once more, with a nose that goes up and
//            down a slope and lamps that are lit
//   WALKERS  the people who walk (city.js seen.movers with walk): MOVERS once more, with limbs that swing from how far each has walked
//   LAMPS    lit and dark lenses (city.js seen.lamps), and the glow round what is lit
//   *_caster what throws a shadow, drawn into the sun's two maps
//
// A source holds at most 64 functions (foundation/04_shader takes no more for Metal): MATERIALS and LIGHT are nearly that.
//
// Colours are light (linear) until to_screen. The sun stands still, so all light that is not its own ray (the sky's, and
// what walls and ground send on) was worked out once for every few metres of air (city/bake_light.py) and lies in two
// pictures, layer beside layer: its mean colour, and how much more of it comes from which side.
const FRAME = `
struct Frame {
	// from the eye to the screen: a place has the eye taken away first (view_from_eye in city.js says why). For a caster the world to
	// the shadow map
	view: mat4x4f,
	// the world to the shadow map round the bird, and to the whole city's
	near_light: mat4x4f,
	far_light: mat4x4f,
	// xyz towards the sun, w how much of the piece shows, 0 to 1
	sun: vec4f,
	// rgb the sun's light on a face turned to it, w the exposure
	sun_light: vec4f,
	// rgb the light of a whole open sky on flat ground, w the haze a metre
	sky_light: vec4f,
	// xyz the camera, w the first number of this draw in chosen
	eye: vec4f,
	// a texel of the near and the far shadow map: x y as a share of the map, z w in metres
	texel: vec4f,
	// the light's cells: xyz the middle of the first, w the time in seconds
	cells_from: vec4f,
	// xyz a cell's size, w how far goods behind a shop's glass are drawn, a share of SHOWN_TO
	cell: vec4f,
	// how many there are across, up and deep, w how many layers lie side by side in the pictures
	cells: vec4f,
	// a piece's own corners to the world
	model: mat4x4f,
	// x the mix of a bird's two frames, y how shiny a piece is, z 1 for the second player's bird, w how much of the light in the
	// air reaches it
	piece: vec4f,
	// x how high over its foot a tree beside the road begins to have leaves, metres (0: as it grew)
	trees: vec4f,
	// a placed thing fades away between x and y metres from the eye (y 0: it does not), and its flat picture comes there; a letter
	// is seen as far as -x times its height, at least y metres; for a piece x is how much lacquer lies on it, for the shade under a car x and y are its size. For windows as flat pictures z is from where on they lie on their whole walls
	fade: vec4f,
}
@group(0) @binding(0) var<uniform> frame: Frame;
`

// a placed part's corner in the world, from its 40 bytes in parts.bin and its thing's 40 bytes in placed.bin
const PLACING = `
struct Stood {
	place: vec3f,
	normal: vec3f,
	// from the thing's foot, turned with it: small numbers, so patterns lie still
	own: vec3f,
}

fn way_along(turn: f32) -> vec3f {
	return vec3f(cos(turn), 0.0, -sin(turn));
}

fn way_out(turn: f32) -> vec3f {
	return vec3f(sin(turn), 0.0, cos(turn));
}

fn stood(corner: u32, thing: u32) -> Stood {
	let turn = bitcast<f32>(placed[thing + 3u]);
	let first = placed[thing + 4u];
	let size = vec3f(f32(first & 65535u), f32(first >> 16u), f32(placed[thing + 5u] & 65535u)) / 2000.0;
	let across = bitcast<f32>(part_corners[corner]) * size.x + bitcast<f32>(part_corners[corner + 1u]);
	let up = bitcast<f32>(part_corners[corner + 2u]) * size.y + bitcast<f32>(part_corners[corner + 3u]) * size.x + bitcast<f32>(part_corners[corner + 4u]);
	let out = bitcast<f32>(part_corners[corner + 5u]) * size.z + bitcast<f32>(part_corners[corner + 6u]);
	let bent = unpack4x8snorm(part_corners[corner + 7u]).xyz;
	let along = way_along(turn);
	let outward = way_out(turn);
	var answer: Stood;
	answer.own = along * across + vec3f(0.0, up, 0.0) + outward * out;
	answer.place = vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]), bitcast<f32>(placed[thing + 2u])) + answer.own;
	answer.normal = along * bent.x + vec3f(0.0, bent.y, 0.0) + outward * bent.z;
	return answer;
}
`

const CHANCE = `
// two numbers from 0 to 1 for a cell, the same on every GPU: whole numbers stirred (pcg2d, Jarzynski and Olano 2020)
fn chance(cell: vec2i) -> vec2f {
	var stirred = vec2u(bitcast<u32>(cell.x), bitcast<u32>(cell.y)) * 1664525u + vec2u(1013904223u);
	stirred.x += stirred.y * 1664525u;
	stirred.y += stirred.x * 1664525u;
	stirred = stirred ^ (stirred >> vec2u(16u));
	stirred.x += stirred.y * 1664525u;
	stirred.y += stirred.x * 1664525u;
	stirred = stirred ^ (stirred >> vec2u(16u));
	return vec2f(stirred) / 4294967296.0;
}

// whether a leaf card has a leaf at a place on it (metres): one leaf a cell, turned its own way, fewer towards the card's
// edge (full 0). From afar the cells double, so a leaf is never smaller than two pixels
fn leaf_there(at: vec2f, full: f32, pixel: f32) -> bool {
	let size = 0.11 * exp2(ceil(max(0.0, log2(pixel * 2.2 / 0.11))));
	let cell = floor(at / size);
	let own = chance(vec2i(cell));
	let inside = at / size - cell - vec2f(0.5);
	let turn = own.x * 3.14159265;
	let along = inside.x * cos(turn) + inside.y * sin(turn);
	let aside = inside.y * cos(turn) - inside.x * sin(turn);
	return along * along / 0.384 + aside * aside / 0.16 < 1.0 && own.y < full * 1.25;
}
`

const CLEAR_ROAD = `
// how high over a placed thing's foot its leaves begin, metres (0: as it grew): a tree beside the road (city.js mark_trees) is kept
// free so far up, a small one up to a share of its own height
fn leaves_begin(thing: u32) -> f32 {
	let high = f32(placed[thing + 4u] >> 16u) / 2000.0;
	return select(0.0, min(frame.trees.x, 0.45 * high), placed[thing + 6u] >> 24u == 1u);
}

// whether a plant's face is on one of a tree's branches: a twig's card or the branch's own bark (picture: as in Corner)
fn on_branch(picture: vec3f) -> bool {
	return picture.z > 3.5;
}

// whether a plant's face is bark
fn is_bark(picture: vec3f) -> bool {
	return (abs(picture.z - 2.0) < 0.5 || on_branch(picture)) && picture.y > 0.748;
}

// whether a leaf hangs lower than that: the edge is uneven, as a hand cuts it. A branch whose leaves reach hardly higher goes whole, its
// bark and its leaves (tools/city/library/carried.py tells how high they reach, in 1/250 of the tree's height); the stem stays
fn cut_off(own: vec3f, picture: vec3f, begins: f32, high: f32) -> bool {
	let bare = on_branch(picture) && (picture.z - 4.0) / 250.0 * high < begins + 0.5;
	let low = !is_bark(picture) && own.y < begins + 0.5 * (chance(vec2i(floor(vec2f(own.x + own.z, own.x - own.z) * 2.5))).x - 0.5);
	return begins > 0.0 && (bare || low);
}
`

// The faces of plants: what their picture shows at a place of it (0 to 1; tools/city/plants/plant_pictures.py): how bright (0.5:
// the plant's own colour), how warm its green, twig (1) or leaf (0), and there (0.5 and more) or not. From afar its dots are
// drawn together, and "there" becomes the share of them that was there: it is then held against a number by chance for each
// place of the picture, so that as much of a card shows from afar as from near and no card turns solid
const TWIGS = `
fn twig_at(at: vec2f, change: vec4f) -> vec4f {
	let halvings = clamp(log2(max(sqrt(length(change.xy) * length(change.zw)) * 2048.0, 1.0)), 0.0, 6.0);
	let near = textureSampleLevel(twigs, picture_sampler, at, floor(halvings));
	let seen = mix(near, textureSampleLevel(twigs, picture_sampler, at, floor(halvings) + 1.0), fract(halvings));
	// the places are one or two pixels wide and stay where they are on the card while the eye moves
	let cell = vec2i(floor(at * 2048.0 / exp2(ceil(halvings) + step(1.0, halvings))));
	let least = mix(0.5, chance(cell).x * 0.94 + 0.03, smoothstep(0.4, 1.6, halvings));
	return vec4f(seen.rgb, seen.a - least + 0.5);
}
`

const LIGHT = FRAME + `
@group(0) @binding(1) var near_map: texture_depth_2d;
@group(0) @binding(2) var far_map: texture_depth_2d;
@group(0) @binding(3) var light_map: texture_2d<f32>;
@group(0) @binding(4) var side_map: texture_2d<f32>;
@group(0) @binding(5) var map_sampler: sampler_comparison;
@group(0) @binding(6) var picture_sampler: sampler;
` + CHANCE + `
// how much of a pattern shows: all of it while a cell is four pixels or more, none once it is smaller than 1.3
fn told(pixel: f32) -> f32 {
	return clamp(1.5 - 2.0 * pixel, 0.0, 1.0);
}

// smooth hills between 0 and 1, one a cell, flat at their mean once a cell is too small to see; pixel in cells
fn hills(at: vec2f, pixel: f32) -> f32 {
	let share = told(pixel);
	var height = 0.5;
	if (share > 0.0) {
		let cell = floor(at);
		let inside = at - cell;
		let eased = inside * inside * (vec2f(3.0) - 2.0 * inside);
		let first = vec2i(cell);
		let low = mix(chance(first).x, chance(first + vec2i(1, 0)).x, eased.x);
		let high = mix(chance(first + vec2i(0, 1)).x, chance(first + vec2i(1, 1)).x, eased.x);
		height = mix(0.5, mix(low, high, eased.y), share);
	}
	return height;
}

// hills on hills on hills
fn rough(at: vec2f, pixel: f32) -> f32 {
	return 0.55 * hills(at, pixel) + 0.3 * hills(at * 2.17 + vec2f(19.1, 3.7), pixel * 2.17) + 0.15 * hills(at * 4.71 + vec2f(7.7, 31.3), pixel * 4.71);
}

// how much of a pixel lies in a joint, exactly (a box filter): joints wide broad about every whole number of at, the
// pixel pixel wide, all three in the same unit
fn joint(at: f32, wide: f32, pixel: f32) -> f32 {
	let seen = max(pixel, 0.0001);
	let low = at + 0.5 * wide - 0.5 * seen;
	let high = low + seen;
	return clamp(((floor(high) - floor(low)) * wide + min(fract(high), wide) - min(fract(low), wide)) / seen, 0.0, 1.0);
}

// how much of the pixel lies within half of the middle (all in metres)
fn within(from_middle: f32, half: f32, pixel: f32) -> f32 {
	return clamp((half - abs(from_middle)) / max(pixel, 0.0001) + 0.5, 0.0, 1.0);
}

// the light from a way of the sky: pale at the horizon, deep above, brighter about the sun
fn sky_at(way: vec3f) -> vec3f {
	var light = vec3f(0.0);
	let up = clamp(way.y, 0.0, 1.0);
	let near_sun = max(dot(way, frame.sun.xyz), 0.0);
	let blue = mix(vec3f(1.30, 1.38, 1.45), vec3f(0.42, 0.70, 1.30), sqrt(up));
	light = frame.sky_light.rgb * blue + frame.sun_light.rgb * (0.05 * pow(near_sun, 6.0) + 0.4 * pow(near_sun, 300.0));
	return light;
}

fn in_map(light: mat4x4f, place: vec3f) -> vec3f {
	let at = light * vec4f(place, 1.0);
	return vec3f(0.5 + 0.5 * at.x, 0.5 - 0.5 * at.y, at.z);
}

// Where nine comparisons go round a place on a shadow map, and how much each counts: with the sampler's own filter between four
// texels they make one soft hill five texels wide, so a shadow's edge is smooth however large the texels are (its texel: step)
struct Soft {
	across: vec3f,
	down: vec3f,
	wide: vec3f,
	high: vec3f,
}

fn soft(at: vec2f, step: f32) -> Soft {
	let texel = at / step;
	let corner = floor(texel + vec2f(0.5));
	let rest = texel + vec2f(0.5) - corner;
	let wide = vec3f(4.0 - 3.0 * rest.x, 7.0, 1.0 + 3.0 * rest.x);
	let high = vec3f(4.0 - 3.0 * rest.y, 7.0, 1.0 + 3.0 * rest.y);
	let across = vec3f((3.0 - 2.0 * rest.x) / wide.x - 2.0, (3.0 + rest.x) / wide.y, rest.x / wide.z + 2.0);
	let down = vec3f((3.0 - 2.0 * rest.y) / high.x - 2.0, (3.0 + rest.y) / high.y, rest.y / high.z + 2.0);
	return Soft((vec3f(corner.x - 0.5) + across) * step, (vec3f(corner.y - 0.5) + down) * step, wide / 12.0, high / 12.0);
}

fn near_row(around: Soft, down: f32, deep: f32) -> f32 {
	let one = textureSampleCompareLevel(near_map, map_sampler, vec2f(around.across.x, down), deep);
	let two = textureSampleCompareLevel(near_map, map_sampler, vec2f(around.across.y, down), deep);
	let three = textureSampleCompareLevel(near_map, map_sampler, vec2f(around.across.z, down), deep);
	return dot(around.wide, vec3f(one, two, three));
}

fn near_share(at: vec3f) -> f32 {
	let around = soft(at.xy, frame.texel.x);
	return dot(around.high, vec3f(near_row(around, around.down.x, at.z), near_row(around, around.down.y, at.z), near_row(around, around.down.z, at.z)));
}

fn far_row(around: Soft, down: f32, deep: f32) -> f32 {
	let one = textureSampleCompareLevel(far_map, map_sampler, vec2f(around.across.x, down), deep);
	let two = textureSampleCompareLevel(far_map, map_sampler, vec2f(around.across.y, down), deep);
	let three = textureSampleCompareLevel(far_map, map_sampler, vec2f(around.across.z, down), deep);
	return dot(around.wide, vec3f(one, two, three));
}

fn far_share(at: vec3f) -> f32 {
	let around = soft(at.xy, frame.texel.y);
	return dot(around.high, vec3f(far_row(around, around.down.x, at.z), far_row(around, around.down.y, at.z), far_row(around, around.down.z, at.z)));
}

// how much of the sun reaches a place: the near map inside it, the whole city's outside it, one fading into the other.
// The place is moved off its face by two texels, more the more the light grazes it, so a wall does not shade
// itself; outside both maps all is lit (Vulkan's and D3D12's sampler repeats, so the edge is checked here)
fn sun_share(place: vec3f, normal: vec3f) -> f32 {
	let facing = dot(normal, frame.sun.xyz);
	let slant = 2.0 * sqrt(max(0.0, 1.0 - facing * facing));
	let near_at = in_map(frame.near_light, place + normal * slant * frame.texel.z);
	// the ground far under a high bird lies deeper than the near map reaches
	let beyond = select(smoothstep(0.42, 0.48, max(abs(near_at.x - 0.5), abs(near_at.y - 0.5))), 1.0, near_at.z > 0.998);
	var share = 0.0;
	let sunny = facing > 0.0;
	if (sunny && beyond < 1.0) {
		share += (1.0 - beyond) * near_share(near_at);
	}
	if (sunny && beyond > 0.0) {
		let far_at = in_map(frame.far_light, place + normal * slant * frame.texel.w);
		let covered = step(max(abs(far_at.x - 0.5), abs(far_at.y - 0.5)), 0.499);
		share += beyond * mix(1.0, far_share(far_at), covered);
	}
	return share;
}

// the light that is not the sun's own ray, in the air by a place: its mean, and how much more comes from which side
struct Around {
	light: vec3f,
	side: vec3f,
}

// where a layer of the light's cells lies in its picture (at: the cell across and deep), 0 to 1
fn on_layer(at: vec2f, layer: f32) -> vec2f {
	let row = floor(layer / frame.cells.w);
	return (vec2f(layer - row * frame.cells.w, row) * frame.cells.xz + at + vec2f(0.5)) / vec2f(textureDimensions(light_map));
}

fn around_at(place: vec3f, normal: vec3f) -> Around {
	let at = (place + normal * 0.45 * frame.cell.x - frame.cells_from.xyz) / frame.cell.xyz;
	let flat = clamp(at.xz, vec2f(0.0), frame.cells.xz - vec2f(1.0));
	let layer = clamp(at.y, 0.0, frame.cells.y - 1.001);
	let low = floor(layer);
	let one = on_layer(flat, low);
	let two = on_layer(flat, low + 1.0);
	var around: Around;
	let light = mix(textureSampleLevel(light_map, picture_sampler, one, 0.0).rgb, textureSampleLevel(light_map, picture_sampler, two, 0.0).rgb, layer - low);
	let side = mix(textureSampleLevel(side_map, picture_sampler, one, 0.0).rgb, textureSampleLevel(side_map, picture_sampler, two, 0.0).rgb, layer - low);
	around = Around(light * light * 3.0, side * 4.0 - vec3f(2.0));
	return around;
}

fn light_around(around: Around, normal: vec3f) -> vec3f {
	return around.light * max(0.06, 1.0 + dot(around.side, normal));
}

// what a smooth face mirrors: the sky over the roofs, and under them the fronts that stand that way, as bright as the light in the
// air before them makes them. blurred: how softly the one goes over into the other (a wet street 0.3, a pane 0.08)
fn mirrored_at(place: vec3f, bounced: vec3f, blurred: f32) -> vec3f {
	let ahead = normalize(vec3f(bounced.x, 0.0, bounced.z) + vec3f(0.00001, 0.0, 0.0));
	let there = around_at(place + ahead * 20.0 + vec3f(0.0, 4.5, 0.0), vec3f(0.0));
	let front = (light_around(there, -ahead) + frame.sun_light.rgb * 0.4 * max(-dot(ahead, frame.sun.xyz), 0.0)) * vec3f(0.40, 0.36, 0.31);
	let open = dot(there.light, vec3f(0.3333)) / max(dot(frame.sky_light.rgb, vec3f(0.3333)), 0.001);
	let roofs = clamp(0.72 - 0.78 * open, 0.03, 0.6);
	return mix(front, sky_at(normalize(vec3f(bounced.x, max(bounced.y, 0.02), bounced.z))), smoothstep(roofs - blurred - 0.04, roofs + blurred, bounced.y));
}

// what a face is: its colour (the share of light it sends back), the way it faces, how sharp and how strong its shine
struct Surface {
	color: vec3f,
	normal: vec3f,
	gloss: f32,
	mirror: f32,
}

// the light a face sends to the eye. reached: how much of the sun gets there
fn lit(surface: Surface, place: vec3f, around: Around, reached: f32) -> vec3f {
	let to_eye = normalize(frame.eye.xyz - place);
	let sun = frame.sun_light.rgb * reached;
	let facing = max(dot(surface.normal, frame.sun.xyz), 0.0);
	let halfway = normalize(to_eye + frame.sun.xyz);
	let sharp = exp2(1.0 + 9.0 * surface.gloss);
	let shine = surface.mirror * (sharp + 8.0) * 0.125 * pow(max(dot(surface.normal, halfway), 0.0), sharp) * facing;
	// a smooth face mirrors what is round it too, more the more it is seen edge on
	let edge_on = pow(1.0 - clamp(dot(surface.normal, to_eye), 0.0, 1.0), 5.0);
	let mirrored = light_around(around, reflect(-to_eye, surface.normal)) * surface.gloss * mix(surface.mirror, 1.0, edge_on);
	var light = surface.color * (sun * facing + light_around(around, surface.normal)) + sun * shine + mirrored;
	return light;
}

// the air between the eye and a place: its own light, the sky's low over that way, takes the colour's over
fn through_air(color: vec3f, place: vec3f) -> vec3f {
	let way = place - frame.eye.xyz;
	let far = length(way);
	let clear = exp(-far * frame.sky_light.w);
	return mix(sky_at(normalize(vec3f(way.x, max(way.y, 0.0) + 0.03 * far, way.z))), color, clear);
}

fn linear_of(color: vec3f) -> vec3f {
	return select(pow((color + vec3f(0.055)) / 1.055, vec3f(2.4)), color / 12.92, color <= vec3f(0.04045));
}

fn screen_of(color: vec3f) -> vec3f {
	let held = clamp(color, vec3f(0.0), vec3f(1.0));
	return select(1.055 * pow(held, vec3f(0.41666667)) - vec3f(0.055), held * 12.92, held <= vec3f(0.0031308));
}

// what is under 0.76 keeps its colour, what is over bends towards 1 and pales: the upper half of Khronos's PBR Neutral
// curve (Apache License 2.0)
fn toned(light: vec3f) -> vec3f {
	let peak = max(max(light.r, max(light.g, light.b)), 0.0001);
	let over = max(peak, 0.76);
	let bent = 1.0 - 0.0576 / (over - 0.52);
	let white = 1.0 - 1.0 / (0.15 * (over - bent) + 1.0);
	return select(light, mix(light * (bent / peak), vec3f(bent), white), peak > 0.76);
}

// a number from 0 to 1 for each pixel, spread evenly over its neighbours
fn dither(pixel: vec2f) -> f32 {
	return fract(52.9829189 * fract(dot(pixel, vec2f(0.06711056, 0.00583715))));
}

// a letter is never seen farther than this (city.js SEEN_MOST), and one so high is seen as far as that (LETTER_LARGE); a letter's
// fade.x is LETTER_TIMES with what the detail leaves of it
const LETTER_MOST = 260.0;
const LETTER_LARGE = 0.29;
const LETTER_TIMES = 220.0;
// how far a thing so high has faded that stands at a place: 0 all there, 1 gone (frame.fade)
fn faded(place: vec3f, high: f32) -> f32 {
	let is_letter = frame.fade.x < 0.0;
	let read = select(clamp(-frame.fade.x * high, frame.fade.y, LETTER_MOST), LETTER_MOST * -frame.fade.x / LETTER_TIMES, high >= LETTER_LARGE);
	let ends = select(frame.fade.y, read, is_letter);
	let begins = select(frame.fade.x, 0.88 * ends, is_letter);
	return select(0.0, clamp((distance(place, frame.eye.xyz) - begins) / max(ends - begins, 0.001), 0.0, 1.0), frame.fade.y > 0.0);
}

// whether this pixel of something partly there is left out: a gate the bird is going through fades so (frame.sun.w)
fn left_out(pixel: vec2f) -> bool {
	return frame.sun.w < 1.0 && frame.sun.w <= dither(pixel);
}

// light onto the screen's 8 bits: the exposure, the curve, the screen's own scale, and a grain of half a step so the
// sky's slow slope shows no bands
fn to_screen(light: vec3f, pixel: vec2f) -> vec4f {
	let shown_light = light * frame.sun_light.w;
	let grey = vec3f(dot(shown_light, vec3f(0.2126, 0.7152, 0.0722)));
	return vec4f(screen_of(toned(mix(grey, shown_light, 0.88))) + vec3f((dither(pixel) - 0.5) / 255.0), 1.0);
}
`

// The numbers are city/mesh.py's MATERIALS in their order. Every pattern is drawn in metres on the face, takes the pixel's
// size in the same metres and fades to its own mean before it is too small to see: nothing shimmers far away, nothing is
// blurred close by. Derivatives are taken before the switch: inside a branch they are an error in WebGPU.
const MATERIALS = `
const PAINT = 0u;
const PLASTER = 1u;
const STONE = 2u;
const BRICK = 3u;
const WOOD = 4u;
const GLASS = 5u;
const SHEET_METAL = 6u;
const CLAY_TILE = 7u;
const COPPER = 8u;
const IRON = 9u;
const SETTS = 10u;
const SLABS = 11u;
const GRAVEL = 12u;
const GRASS = 13u;
const WATER = 14u;
const LEAVES = 15u;
const CLOTH = 16u;
const LAMP = 17u;
const ASPHALT = 18u;
const LETTERS = 19u;
const SETTS_ARCHED = 20u;
const SETTS_LARGE = 21u;
const BLOCKS = 22u;
const COBBLES = 23u;
const GOLD = 24u;
const BARK = 25u;
const ROOM = 26u;
const JOINTED = 27u;
const FRONT = 28u;
const PLATES = 29u;
const TURN = 6.2831853;

// where a place lies on its face in metres (at: along it, and up it), and the two ways: on a wall along it to the right
// and up, on a roof along its eaves and up its slope, on flat ground east and north
// the stones a street is laid with
fn is_paving(material: u32) -> bool {
	return (material >= SETTS && material <= SLABS) || (material >= SETTS_ARCHED && material <= COBBLES) || material == PLATES;
}

struct Laid {
	at: vec2f,
	along: vec3f,
	rise: vec3f,
}

fn laid_on(place: vec3f, normal: vec3f) -> Laid {
	let level = abs(normal.y) > 0.985;
	let along = select(normalize(vec3f(normal.z, 0.0, 0.00001 - normal.x)), vec3f(1.0, 0.0, 0.0), level);
	let rise = cross(normal, along);
	return Laid(vec2f(dot(place, along), dot(place, rise)), along, rise);
}

// stones, bricks or boards in rows, size long and high with their joint, shift the share of a length each row is moved
// by. x how much of the pixel is joint, y the stone's own number (0 to 1, its mean where stones are too small to see),
// zw where in its stone the place is, -1 to 1 from its middle
fn courses(at: vec2f, size: vec2f, joint_wide: f32, shift: f32, pixel: vec2f) -> vec4f {
	let row = floor(at.y / size.y);
	let along = at.x / size.x + shift * row;
	let bed = joint(at.y / size.y, joint_wide / size.y, pixel.y / size.y);
	let head = joint(along, joint_wide / size.x, pixel.x / size.x);
	let own = chance(vec2i(i32(floor(along)), i32(row))).x;
	return vec4f(bed + head - bed * head, mix(0.5, own, told(max(pixel.x / size.x, pixel.y / size.y))), fract(along) * 2.0 - 1.0, fract(at.y / size.y) * 2.0 - 1.0);
}

// lime plaster: patches a few metres wide where it was mended and washed again, the trowel's marks, dirt the rain ran
// down in, and a dark damp foot (above: metres over the ground) with a ragged edge
fn plaster(painted: vec3f, at: vec2f, above: f32, pixel: f32) -> vec3f {
	let mended = rough(at * 0.45, pixel * 0.45);
	let trowel = rough(at * 9.0, pixel * 9.0);
	let run = hills(vec2f(at.x * 4.0, at.y * 0.35), pixel * 4.0);
	let washed = painted * (0.87 + 0.26 * mended) * (0.95 + 0.10 * trowel);
	let streaked = washed * (1.0 - 0.08 * smoothstep(0.66, 0.95, run));
	let damp = 1.0 - smoothstep(0.1, 1.2, above + 1.2 * (mended - 0.5));
	return streaked * mix(vec3f(1.0), vec3f(0.60, 0.58, 0.55), 0.7 * damp);
}

// plaster drawn into blocks: courses 0.38 m high, blocks about 1.05 m long, joints 4 cm wide whose slopes catch the light
// and whose bottoms lie in shade
fn jointed(painted: vec3f, laid: Laid, normal: vec3f, above: f32, pixel: vec2f) -> Surface {
	let row = floor(laid.at.y / 0.38);
	let from_level = laid.at.y - 0.38 * floor(laid.at.y / 0.38 + 0.5);
	let along = laid.at.x + 0.525 * row;
	let from_upright = along - 1.05 * floor(along / 1.05 + 0.5);
	let level = within(from_level, 0.02, pixel.y) * (1.0 - smoothstep(0.004, 0.024, abs(from_level)) * told(pixel.y / 0.04));
	let upright = within(from_upright, 0.02, pixel.x) * (1.0 - smoothstep(0.004, 0.024, abs(from_upright)) * told(pixel.x / 0.04));
	let level_slope = within(from_level, 0.022, pixel.y) * told(pixel.y / 0.04) * sign(from_level);
	let upright_slope = within(from_upright, 0.022, pixel.x) * told(pixel.x / 0.04) * sign(from_upright);
	let bent = normalize(normal - 0.8 * (laid.rise * level_slope + laid.along * upright_slope));
	let deep = max(level, upright);
	return Surface(plaster(painted, laid.at, above, max(pixel.x, pixel.y)) * (1.0 - 0.45 * deep), bent, 0.0, 0.0);
}

// cut sandstone: rows 0.42 m high, stones about 0.9 m long, each its own shade and vein
fn ashlar(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let moved = chance(vec2i(i32(floor(at.y / 0.42)), 7)).x;
	let stone = courses(at + vec2f(0.9 * moved, 0.0), vec2f(0.9, 0.42), 0.008, 0.0, pixel);
	let vein = rough(vec2f(at.x * 1.4, at.y * 6.0), pixel.y * 6.0);
	let grain = hills(at * 60.0, max(pixel.x, pixel.y) * 60.0);
	return painted * (0.88 + 0.24 * stone.y) * (0.90 + 0.14 * vein + 0.06 * grain) * (1.0 - 0.45 * stone.x);
}

// brick, 26 x 8 cm with its joint of 12 mm (Stockholm's of about 1900), each stone burnt a little otherwise; the joint is
// grey mortar in the shade between two stones, never white
fn brick(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let stone = courses(at, vec2f(0.262, 0.078), 0.012, 0.5, pixel);
	let burnt = mix(painted * vec3f(0.80, 0.76, 0.76), painted * vec3f(1.16, 1.18, 1.18), stone.y);
	let grain = rough(at * 24.0, max(pixel.x, pixel.y) * 24.0);
	return mix(burnt * (0.90 + 0.20 * grain), mix(painted, vec3f(0.40, 0.38, 0.34), 0.6), stone.x * 0.6);
}

// painted wood: a faint grain along the longer way, no boards of its own (a door's panels are its model's)
fn wood(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let grain = hills(vec2f(at.x * 70.0, at.y * 4.0), pixel.x * 70.0);
	let worn = rough(at * 1.7, max(pixel.x, pixel.y) * 1.7);
	return painted * (0.94 + 0.12 * grain) * (0.90 + 0.20 * worn);
}

// a sheet metal roof, painted: a standing seam every 0.6 m up the slope, its lit side and its shade a finger apart, a
// flat cross seam every 1.9 m, every other field half a length on, and the soot of the years
fn sheet_metal(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let field = floor(at.x / 0.6);
	let bright = joint((at.x + 0.012) / 0.6, 0.03, pixel.x / 0.6);
	let dark = joint((at.x - 0.014) / 0.6, 0.05, pixel.x / 0.6);
	let across = joint(at.y / 1.9 + 0.5 * field, 0.008, pixel.y / 1.9);
	let soot = rough(vec2f(at.x * 0.9, at.y * 0.3), max(pixel.x, pixel.y) * 0.9);
	let sheet = mix(0.5, chance(vec2i(i32(field), i32(floor(at.y / 1.9 + 0.5 * field)))).x, told(pixel.x / 0.6));
	return painted * (0.80 + 0.40 * soot) * (0.93 + 0.14 * sheet) * (1.0 + 0.45 * bright) * (1.0 - 0.5 * dark) * (1.0 - 0.4 * across);
}

// how a clay tile's S lies: its slope along the eaves (-1 to 1), gone once a tile is too small to see
fn tile_slope(at: vec2f, pixel: vec2f) -> f32 {
	return cos(at.x / 0.21 * TURN) * told(pixel.x / 0.21);
}

// clay tiles 21 cm wide, a row every 33 cm, each its own red, the trough and the lip over the next row in shade
fn tiles(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let tile = vec2i(i32(floor(at.x / 0.21)), i32(floor(at.y / 0.33)));
	let own = mix(0.5, chance(tile).x, told(max(pixel.x / 0.21, pixel.y / 0.33)));
	let trough = 0.5 - 0.5 * sin(at.x / 0.21 * TURN) * told(pixel.x / 0.21);
	let lip = joint(at.y / 0.33, 0.10, pixel.y / 0.33);
	let moss = rough(at * 0.6, max(pixel.x, pixel.y) * 0.6);
	return painted * (0.80 + 0.40 * own) * (1.0 - 0.35 * trough) * (1.0 - 0.5 * lip) * mix(vec3f(1.0), vec3f(0.66, 0.72, 0.58), 0.6 * smoothstep(0.55, 0.85, moss));
}

// copper gone green: the brown it was shows where the rain keeps it washed, in streaks down the slope
fn copper(painted: vec3f, at: vec2f, pixel: vec2f) -> vec3f {
	let washed = rough(vec2f(at.x * 2.2, at.y * 0.22), pixel.x * 2.2);
	let green = painted * (0.80 + 0.40 * rough(at * 1.7, max(pixel.x, pixel.y) * 1.7));
	let seam = joint(at.x / 0.6, 0.04, pixel.x / 0.6);
	return mix(green, vec3f(0.10, 0.08, 0.06), 0.55 * smoothstep(0.6, 0.85, washed)) * (1.0 - 0.4 * seam);
}

// rows bent into arches 1.3 m wide, a quarter of a circle each, their crowns along the street: how small setts lie on
// the wider streets. Towards an arch's ends the rows come closer, as the pavers pick smaller stones there. z: how steep
// the row runs there
fn arched(at: vec2f) -> vec3f {
	let wide = 1.3;
	let radius = 0.9192;
	let arch = floor(at.x / wide);
	let from_middle = at.x - (arch + 0.5) * wide;
	let rise = sqrt(radius * radius - from_middle * from_middle);
	return vec3f(asin(from_middle / radius) * radius + arch * 7.31, at.y - rise, abs(from_middle) / rise);
}

// what one walks on: stones in rows across the street, size long and high, gap the sand between them, round how high
// their worn tops rise (0 flat slabs, 1 field stones). way: the street's direction, radians clockwise from north. change:
// how at changes from this pixel to the next one right (xy) and down (zw), turned with the street, so that the rows stay
// sharp where only their length is lost
fn paving(painted: vec3f, at: vec2f, way: f32, size: vec2f, gap: f32, round: f32, bent: bool, change: vec4f) -> Surface {
	let across = vec2f(cos(way), -sin(way));
	let along = vec2f(sin(way), cos(way));
	var pixel = abs(vec2f(dot(change.xy, across), dot(change.xy, along))) + abs(vec2f(dot(change.zw, across), dot(change.zw, along)));
	var turned = vec2f(dot(at, across), dot(at, along));
	if (bent) {
		let on_arch = arched(turned);
		turned = on_arch.xy;
		pixel = vec2f(pixel.x * (1.0 + 0.4 * on_arch.z), pixel.y + pixel.x * on_arch.z);
	}
	let shaken = turned + vec2f(0.1 * size.x * chance(vec2i(i32(floor(turned.y / size.y)), 5)).x, 0.0);
	let stone = courses(shaken, size, gap, 0.43, pixel);
	let near = told(max(pixel.x / size.x, pixel.y / size.y));
	// the top's own bend: a stone tilts as laid, and falls off towards its edges
	let lean = (chance(vec2i(floor(shaken / size) * 3.0)) - vec2f(0.5)) * 0.10;
	let falls = (stone.zw * stone.zw * stone.zw * 0.55 + lean) * round * near;
	let tilt = across * falls.x + along * falls.y;
	let edge = max(abs(stone.z), abs(stone.w));
	let bright = dot(painted, vec3f(0.3, 0.5, 0.2));
	let greyer = mix(painted, vec3f(bright) * vec3f(1.02, 1.0, 1.03), 0.75 * step(0.52, fract(stone.y * 7.31)) * near);
	let granite = greyer * mix(vec3f(0.78, 0.80, 0.83), vec3f(1.22, 1.17, 1.12), stone.y);
	let grain = hills(at * 90.0, max(abs(change.x) + abs(change.z), abs(change.y) + abs(change.w)) * 90.0);
	let worn = rough(at * 0.5, max(pixel.x, pixel.y) * 0.5);
	let color = mix(granite * (0.94 + 0.12 * grain) * (1.0 - 0.30 * round * near * smoothstep(0.6, 1.0, edge)), painted * vec3f(0.46, 0.42, 0.36), stone.x) * (0.86 + 0.28 * worn);
	return Surface(color, normalize(vec3f(tilt.x, 1.0, -tilt.y)), 0.22, 0.02);
}

// square concrete plates of 35 cm, joint on joint both ways: each a little lighter or darker, all worn where people walk
fn plates(painted: vec3f, at: vec2f, way: f32, change: vec4f) -> Surface {
	let across = vec2f(cos(way), -sin(way));
	let along = vec2f(sin(way), cos(way));
	let pixel = abs(vec2f(dot(change.xy, across), dot(change.xy, along))) + abs(vec2f(dot(change.zw, across), dot(change.zw, along)));
	let plate = courses(vec2f(dot(at, across), dot(at, along)), vec2f(0.35, 0.35), 0.006, 0.0, pixel);
	let grain = hills(at * 90.0, max(abs(change.x) + abs(change.z), abs(change.y) + abs(change.w)) * 90.0);
	let worn = rough(at * 0.5, max(pixel.x, pixel.y) * 0.5);
	let color = mix(painted * mix(0.88, 1.12, plate.y) * (0.95 + 0.10 * grain), painted * vec3f(0.52, 0.49, 0.45), plate.x) * (0.88 + 0.24 * worn);
	return Surface(color, vec3f(0.0, 1.0, 0.0), 0.15, 0.02);
}

// the water's slope at a place, east and south, from hills that drift with the wind over each other: swell, waves and
// ripples, each its own way and gone once it is too small to see. z how rough what is left out makes it
fn drifting(at: vec2f, way: vec2f, long: f32, high: f32, time: f32, pixel: f32) -> vec2f {
	// a little stretched across the wind, as wind waves are
	let across = vec2f(-way.y, way.x);
	let own = vec2f(dot(at, way), 0.45 * dot(at, across)) / long + vec2f(time, 0.13 * time);
	let step = 0.35;
	let seen = pixel / long;
	let here = hills(own, seen);
	let slope = vec2f(hills(own + vec2f(step, 0.0), seen) - here, hills(own + vec2f(0.0, step), seen) - here) * (high / (step * long));
	return way * slope.x + across * slope.y * 0.45;
}

fn waves(place: vec3f, time: f32, pixel: f32) -> vec3f {
	// gusts: patches of a hundred metres where the water lies calmer or rougher
	let gust = 0.45 + 1.1 * hills(place.xz / 95.0 + vec2f(0.02 * time, 0.0), pixel / 95.0);
	var slope = drifting(place.xz, vec2f(0.83, 0.56), 6.5, 0.30, 0.22 * time, pixel);
	slope += drifting(place.xz + vec2f(31.7, 4.1), vec2f(0.97, -0.24), 2.9, 0.16, 0.42 * time, pixel);
	slope += drifting(place.xz + vec2f(3.3, 57.9), vec2f(0.60, 0.80), 1.1, 0.075, 0.80 * time, pixel);
	slope += drifting(place.xz + vec2f(71.3, 13.7), vec2f(0.99, 0.12), 0.42, 0.030, 1.5 * time, pixel);
	let left_out = 1.0 - 0.25 * (told(pixel / 6.5) + told(pixel / 2.9) + told(pixel / 1.1) + told(pixel / 0.42));
	return vec3f(slope * gust, left_out * gust);
}

// the light water sends to the eye: its own color, and the sky it mirrors, more the flatter it is seen. Waves too small to
// see still tilt the water to and fro: it then mirrors a higher and so a deeper piece of the sky
fn water(place: vec3f, pixel: f32, reached: f32, own: vec3f) -> vec3f {
	let moved = waves(place, frame.cells_from.w, pixel);
	let normal = normalize(vec3f(-moved.x, 1.0, -moved.y));
	let to_eye = normalize(frame.eye.xyz - place);
	let facing = clamp(dot(normal, to_eye), 0.02, 1.0);
	let mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) * (1.0 - 0.45 * min(moved.z, 1.0));
	let bounced = reflect(-to_eye, normal);
	// what comes up from the depth has wandered there for metres: a shadow on the water hardly darkens it
	let deep = own * (frame.sky_light.rgb + frame.sun_light.rgb * frame.sun.y * mix(0.62, 1.0, reached));
	let glitter = pow(max(dot(bounced, frame.sun.xyz), 0.0), mix(600.0, 60.0, min(moved.z, 1.0))) * mix(30.0, 4.0, min(moved.z, 1.0)) * reached;
	return mix(deep, sky_at(normalize(vec3f(bounced.x, abs(bounced.y) + 0.22 * min(moved.z, 1.0), bounced.z))), mirror) + frame.sun_light.rgb * glitter * mirror;
}

// what stands behind a window: a dark room, curtains at its sides, a blind half down, or white curtains right over, by the
// window's own number. at: metres across from the window's middle and up from its foot
fn room_behind(own: vec2f, at: vec2f, size: vec2f) -> f32 {
	let across = abs(at.x) / size.x;
	let folds = 0.82 + 0.18 * sin(at.x * 55.0 + 3.0 * own.x);
	let sides = smoothstep(0.30, 0.33, across + 0.05 * at.y / size.y) * folds;
	let blind = step(1.0 - 0.6 * own.y, at.y / size.y) * 0.9;
	let kind = own.x * 10.0;
	var pale = 0.0;
	if (kind > 9.2) {
		pale = folds;
	} else if (kind > 7.8) {
		pale = blind;
	} else if (kind > 4.2) {
		pale = sides;
	}
	return mix(0.025, 0.30, pale);
}

// the colours of goods: cloth, paper, wood, tin, more pale and dark ones than bright
fn goods_color(own: vec2f) -> vec3f {
	let bright = mix(mix(vec3f(0.50, 0.06, 0.05), vec3f(0.05, 0.12, 0.33), step(0.45, own.y)), vec3f(0.62, 0.42, 0.06), step(0.8, own.y));
	let calm = mix(vec3f(0.62, 0.58, 0.50), vec3f(0.07, 0.07, 0.08), step(0.6, own.y));
	return select(calm, bright, own.x > 0.62);
}

// a shop's dark room looked into from its window: way goes in (x along the wall, y up, z inwards). A floor of boards, a
// ceiling, a back wall three metres in with pictures on it, lamps hanging in it; the street's light (before) reaches its front
fn room_beyond(seed: u32, at: vec2f, size: vec2f, way: vec3f, before: vec3f) -> vec3f {
	let own = chance(vec2i(i32(seed), 41));
	let inward = max(way.z, 0.05);
	let day = before * 0.55 + vec3f(0.10, 0.08, 0.055);
	let deep = 3.2;
	let to_level = select(at.y - 0.05, size.y + 0.25 - at.y, way.y > 0.0) / max(abs(way.y), 0.001);
	let far = min(deep / inward, to_level);
	let met = vec3f(at, 0.0) + way * far;
	var light = mix(vec3f(0.11, 0.09, 0.07), vec3f(0.32, 0.30, 0.27), step(0.0, way.y)) * (0.035 + 0.35 * day * exp(-1.3 * met.z));
	if (far < to_level) {
		let frames = fract(vec2f(met.x / 0.9 + own.y, met.y / 0.75)) - vec2f(0.5);
		let picture = step(abs(frames.x), 0.24) * step(abs(frames.y), 0.30) * step(1.0, met.y);
		light = mix(vec3f(0.22, 0.19, 0.16), goods_color(chance(vec2i(floor(vec2f(met.x / 0.9 + own.y, met.y / 0.75))) + vec2i(i32(seed), 0))), picture * 0.35) * (vec3f(0.045, 0.038, 0.028) + 0.03 * day);
	}
	let lamps = vec3f(at, 0.0) + way * (1.5 / inward);
	let bulb = length(vec2f(fract(lamps.x / 1.15 + own.y) - 0.5, (lamps.y - size.y - 0.05) / 1.15)) * 1.15;
	return light + vec3f(1.5, 1.05, 0.55) * smoothstep(0.085, 0.05, bulb) + vec3f(0.05, 0.035, 0.018) * smoothstep(0.7, 0.0, bulb);
}

// a shop behind its window, looked into: way goes in (x along the wall, y up, z inwards). By its number it sells clothes and
// souvenirs (they hang close behind the pane, small things below them), or a few fine things (two low stands, pictures on the
// back wall), or coffee (small tables, lamps hanging low). The room is dark behind; lamps and the street light its front
fn shop_behind(seed: u32, at: vec2f, size: vec2f, way: vec3f, before: vec3f) -> vec3f {
	let own = chance(vec2i(i32(seed), 41));
	let inward = max(way.z, 0.05);
	let near = at + way.xy * (0.30 / inward);
	let edge = 0.5 * size.x - 0.05;
	let sells = i32(own.x * 2.999);
	let day = before * 0.55 + vec3f(0.10, 0.08, 0.055);
	// the room: a floor of boards, a ceiling, a back wall three metres in
	let deep = 3.2;
	let to_level = select(at.y - 0.05, size.y + 0.25 - at.y, way.y > 0.0) / max(abs(way.y), 0.001);
	let far = min(deep / inward, to_level);
	let met = vec3f(at, 0.0) + way * far;
	var light = mix(vec3f(0.11, 0.09, 0.07), vec3f(0.32, 0.30, 0.27), step(0.0, way.y)) * (0.035 + 0.35 * day * exp(-1.3 * met.z));
	if (far < to_level) {
		let frames = fract(vec2f(met.x / 0.9 + own.y, met.y / 0.75)) - vec2f(0.5);
		let picture = step(abs(frames.x), 0.24) * step(abs(frames.y), 0.30) * step(1.0, met.y);
		light = mix(vec3f(0.22, 0.19, 0.16), goods_color(chance(vec2i(floor(vec2f(met.x / 0.9 + own.y, met.y / 0.75))) + vec2i(i32(seed), 0))), picture * 0.35) * (vec3f(0.045, 0.038, 0.028) + 0.03 * day);
	}
	// lamps in the ceiling, or hanging low over a cafe's tables
	let lamps = vec3f(at, 0.0) + way * (1.5 / inward);
	let low = select(size.y + 0.05, 1.95, sells == 2);
	let bulb = length(vec2f(fract(lamps.x / 1.15 + own.y) - 0.5, (lamps.y - low) / 1.15)) * 1.15;
	light += vec3f(1.5, 1.05, 0.55) * smoothstep(0.085, 0.05, bulb) + vec3f(0.05, 0.035, 0.018) * smoothstep(0.7, 0.0, bulb);
	if (abs(near.x) < edge && near.y > 0.4) {
		if (sells == 0) {
			// shirts and jerseys in rows, their sleeves out, a few places left empty; caps, cups and toys below them
			let row = floor((near.y - 0.95) / 0.68);
			let column = floor(near.x / 0.46 + 0.4 * chance(vec2i(i32(row), i32(seed))).x);
			let thing = chance(vec2i(i32(column) + i32(seed) * 13, i32(row) + 3));
			let inside = vec2f(fract(near.x / 0.46 + 0.4 * chance(vec2i(i32(row), i32(seed))).x) - 0.5, fract((near.y - 0.95) / 0.68));
			let sleeve = step(0.55, inside.y) * step(inside.y, 0.86);
			let cloth = step(abs(inside.x), 0.27 + 0.19 * sleeve) * step(0.10 + 0.25 * thing.y, inside.y) * step(inside.y, 0.90) * step(0.95, near.y);
			let small = chance(vec2i(i32(floor(near.x / 0.17)) + i32(seed) * 7, 23));
			let toy = step(near.y, 0.46 + 0.32 * small.y) * step(abs(fract(near.x / 0.17) - 0.5), 0.42);
			if (cloth > 0.5 && thing.x > 0.18) {
				light = goods_color(thing.yx) * day * (0.55 + 0.25 * inside.y + 0.12 * sin(near.x * 61.0 + thing.x * 9.0));
			} else if (toy > 0.5) {
				light = goods_color(small) * day * 0.6;
			}
		} else if (sells == 1) {
			// two stands with one thing each
			let stand = fract(near.x / 0.95 + own.y) - 0.5;
			let thing = chance(vec2i(i32(floor(near.x / 0.95 + own.y)) + i32(seed) * 5, 77));
			let top = 0.62 + 0.3 * thing.x;
			let wide = 0.09 + 0.13 * thing.y;
			if (abs(stand) < 0.24 && near.y < top) {
				light = vec3f(0.42, 0.40, 0.37) * day * 0.55;
			} else if (length(vec2f(stand * 0.95, near.y - top - wide) * vec2f(1.0, 0.7)) < wide) {
				light = goods_color(thing.yx) * day * (0.5 + 0.9 * max(0.0, near.y - top));
			}
		} else {
			// small round tables close to the window, a cup on each
			let table = fract(near.x / 1.05 + own.y) - 0.5;
			if ((abs(near.y - 0.74) < 0.022 && abs(table) < 0.33) || (abs(table) < 0.02 && near.y < 0.74) || (abs(table - 0.1) < 0.04 && near.y > 0.76 && near.y < 0.85)) {
				light = vec3f(0.30, 0.24, 0.18) * day * 0.8;
			}
		}
	}
	return light;
}

// window glass. Each pane sits a little askew, so each mirrors another piece of the sky, or of the houses opposite when it
// looks below their roofs: the light's own side says how high the open sky begins, and the house opposite is made up from its
// light with dark windows in it. kind: 0 a window with its room, 1 a shop, between them plain dark glass. at: metres across
// from the opening's middle and up from its foot
struct Pane {
	inside: vec3f,
	mirrored: vec3f,
	mirror: f32,
}

fn pane_of(kind: f32, seed: u32, at: vec2f, size: vec2f, way: vec3f, normal: vec3f, along: vec3f, around: Around, far_off: vec2f) -> Pane {
	let own = chance(vec2i(i32(seed), 11));
	// a window's two casements each hang a little askew, a shop's and an office's glass is one sheet
	let piece = select(vec2f(floor(at.x / (0.5 * size.x)), 0.0), vec2f(0.0), kind > 0.25);
	let askew = chance(vec2i(i32(seed) * 7 + i32(piece.x), i32(piece.y)));
	let turned = normalize(normal + along * (askew.x - 0.5) * 0.045 + vec3f(0.0, (askew.y - 0.5) * 0.03, 0.0));
	let bounced = reflect(way, turned);
	let facing = clamp(-dot(way, turned), 0.0, 1.0);
	let mirror = 0.09 + 0.91 * pow(1.0 - facing, 5.0);
	let before = light_around(around, normal);
	// in a lane little light comes in, so the roofs stand high; on a square much does
	let bright = dot(before, vec3f(0.3333)) / max(dot(frame.sky_light.rgb, vec3f(0.3333)), 0.001);
	let roofs = clamp(0.95 - 1.1 * bright, 0.10, 0.9);
	let across_street = 7.0 / max(dot(bounced, normal), 0.12);
	let opposite_at = vec2f(at.x + dot(bounced, along) * across_street, at.y + bounced.y * across_street) / vec2f(2.7, 3.2);
	// plain glass (an office's, whose bars are not known here) mirrors the front opposite without its windows
	// old glass is uneven: the windows opposite have soft edges in it
	let from_window = abs(fract(opposite_at) - vec2f(0.5));
	let opposite_window = (1.0 - smoothstep(0.11, 0.30, from_window.x)) * (1.0 - smoothstep(0.15, 0.36, from_window.y)) * step(0.3, abs(kind - 0.5));
	let opposite = around.light * max(0.1, 1.0 + 1.5 * dot(around.side, bounced)) * mix(vec3f(1.0), vec3f(0.60, 0.64, 0.70), opposite_window * smoothstep(0.03, 0.3, dot(bounced, normal)));
	let seen = mix(opposite, sky_at(vec3f(bounced.x, max(bounced.y, 0.02), bounced.z)), smoothstep(roofs - 0.12, roofs + 0.12, bounced.y));
	var inside = before * 0.03;
	if (kind > 0.75) {
		inside = shop_behind(seed, at, size, vec3f(dot(way, along), way.y, -dot(way, normal)), before);
	} else if (kind < 0.25) {
		inside = before * room_behind(own, at, size);
	}
	return Pane(inside, seen, mirror);
}

fn glass(kind: f32, seed: u32, at: vec2f, size: vec2f, way: vec3f, normal: vec3f, along: vec3f, around: Around, far_off: vec2f) -> vec3f {
	let pane = pane_of(kind, seed, at, size, way, normal, along, around, far_off);
	return pane.inside * (1.0 - pane.mirror) + pane.mirrored * pane.mirror;
}

// a face of a material: its colour, its bend and its shine. above: metres over the ground; way: a street's direction;
// change: how laid.at changes from this pixel to the next one right (xy) and down (zw), dpdx and dpdy of it
fn made_of(material: u32, painted: vec3f, laid: Laid, normal: vec3f, above: f32, way: f32, change: vec4f) -> Surface {
	let pixel = abs(change.xy) + abs(change.zw);
	let largest = max(pixel.x, pixel.y);
	var surface = Surface(painted, normal, 0.0, 0.0);
	switch (material) {
		case PAINT: {
			surface = Surface(painted * (0.95 + 0.10 * rough(laid.at * 3.0, largest * 3.0)), normal, 0.35, 0.03);
		}
		case PLASTER: {
			surface.color = plaster(painted, laid.at, above, largest);
		}
		case STONE: {
			surface.color = ashlar(painted, laid.at, pixel);
		}
		case JOINTED: {
			surface = jointed(painted, laid, normal, above, pixel);
		}
		case BRICK: {
			surface.color = brick(painted, laid.at, pixel);
		}
		case WOOD: {
			surface = Surface(wood(painted, laid.at, pixel), normal, 0.35, 0.03);
		}
		case SHEET_METAL: {
			surface = Surface(sheet_metal(painted, laid.at, pixel), normal, 0.4, 0.05);
		}
		case CLAY_TILE: {
			let bent = normalize(normal + laid.along * 0.55 * tile_slope(laid.at, pixel));
			surface = Surface(tiles(painted, laid.at, pixel), bent, 0.0, 0.0);
		}
		case COPPER: {
			surface = Surface(copper(painted, laid.at, pixel), normal, 0.2, 0.04);
		}
		case IRON: {
			surface = Surface(painted * (0.90 + 0.20 * rough(laid.at * 8.0, largest * 8.0)), normal, 0.5, 0.05);
		}
		case SETTS: {
			surface = paving(painted, laid.at, way, vec2f(0.11, 0.11), 0.012, 0.8, false, change);
		}
		case SETTS_ARCHED: {
			surface = paving(painted, laid.at, way, vec2f(0.11, 0.11), 0.012, 0.8, true, change);
		}
		case SETTS_LARGE: {
			surface = paving(painted, laid.at, way, vec2f(0.215, 0.155), 0.018, 0.9, false, change);
		}
		case BLOCKS: {
			surface = paving(painted, laid.at, way, vec2f(0.205, 0.105), 0.005, 0.15, false, change);
		}
		case SLABS: {
			surface = paving(painted, laid.at, way, vec2f(0.90, 0.60), 0.010, 0.05, false, change);
		}
		case PLATES: {
			surface = plates(painted, laid.at, way, change);
		}
		case COBBLES: {
			surface = paving(painted, laid.at, way, vec2f(0.15, 0.13), 0.030, 1.6, false, change);
		}
		case ASPHALT: {
			surface.color = painted * (0.8 + 0.4 * rough(laid.at * 40.0, largest * 40.0)) * (0.85 + 0.3 * rough(laid.at * 0.4, largest * 0.4));
		}
		case GRAVEL: {
			surface.color = painted * (0.70 + 0.60 * rough(laid.at * 30.0, largest * 30.0)) * (0.88 + 0.24 * rough(laid.at * 0.6, largest * 0.6));
		}
		case GRASS: {
			surface.color = painted * (0.60 + 0.80 * rough(laid.at * vec2f(22.0, 34.0), largest * 34.0)) * mix(vec3f(0.86, 0.92, 0.80), vec3f(1.16, 1.08, 1.04), rough(laid.at * 0.5, largest * 0.5));
		}
		case CLOTH: {
			surface.color = painted * (0.92 + 0.16 * rough(laid.at * 5.0, largest * 5.0));
		}
		case BARK: {
			surface.color = painted * (0.55 + 0.90 * rough(laid.at * vec2f(26.0, 5.0), largest * 26.0));
		}
		case GOLD: {
			surface = Surface(painted, normal, 0.6, 0.7);
		}
		default: {
			surface.color = painted;
		}
	}
	return surface;
}

// a far house's wall: window over window, 2.8 metres apart, the street's wider. up: how many storeys over its foot the
// place is. Its panes hold a dark room or a pale curtain and mirror the sky
fn front(painted: vec3f, laid: Laid, up: f32, place: vec3f, normal: vec3f, around: Around, reached: f32, pixel: vec2f) -> vec3f {
	let size = vec2f(2.8, 3.25);
	let at = vec2f(laid.at.x / size.x, up);
	let half = select(vec2f(0.56, 0.90), vec2f(0.90, 1.10), up < 1.0);
	let from_middle = (fract(at) - vec2f(0.5, 0.52)) * size;
	let seen = told(max(pixel.x / size.x, pixel.y / size.y));
	let opened = mix(4.0 * half.x * half.y / (size.x * size.y), within(from_middle.x, half.x, pixel.x) * within(from_middle.y, half.y, pixel.y), seen);
	let rim = within(from_middle.x, half.x + 0.14, pixel.x) * within(from_middle.y, half.y + 0.14, pixel.y) * seen;
	let own = mix(vec2f(0.5), chance(vec2i(floor(at)) + vec2i(i32(dot(floor(abs(place.xz) / 30.0), vec2f(7.0, 13.0))), 3)), seen);
	let way = normalize(place - frame.eye.xyz);
	let bounced = reflect(way, normal);
	let mirror = 0.10 + 0.90 * pow(1.0 - clamp(-dot(way, normal), 0.0, 1.0), 5.0);
	let before = light_around(around, normal);
	let pane = before * mix(0.03, 0.42, smoothstep(0.62, 0.72, own.x)) * (1.0 - mirror) + sky_at(normalize(vec3f(bounced.x, max(bounced.y, 0.05), bounced.z))) * mirror;
	var lamplit = vec3f(0.0);
	let wall = lit(Surface(mix(painted * (0.90 + 0.20 * rough(laid.at * 0.3, max(pixel.x, pixel.y) * 0.3)), mix(painted, vec3f(0.75), 0.35), rim), normal, 0.0, 0.0), place, around, reached);
	return mix(wall, pane + lamplit, opened);
}

// the light a face of any material sends to the eye. laid: where on its face the pixel is; seed: a number of the thing's own;
// extra: the corner's eighth byte, 0 to 1
fn shown(material: u32, painted: vec3f, place: vec3f, flat_normal: vec3f, laid: Laid, change: vec4f, extra: f32, seed: u32) -> vec3f {
	let ground = is_paving(material);
	let reached = sun_share(place, flat_normal);
	let around = around_at(place, flat_normal);
	var light = vec3f(0.0);
	if (material == GLASS) {
		// glass of no window model: panes of 1.2 x 1.8 metres
		let pane = floor(laid.at / vec2f(1.2, 1.8));
		light = glass(0.5, seed + u32(abs(pane.x) + 57.0 * abs(pane.y)), laid.at - pane * vec2f(1.2, 1.8) - vec2f(0.6, 0.0), vec2f(1.2, 1.8), normalize(place - frame.eye.xyz), flat_normal, laid.along, around, vec2f(max((abs(change.x) + abs(change.z)) / 1.2, (abs(change.y) + abs(change.w)) / 1.8), chance(vec2i(floor(pane / vec2f(6.0, 2.0))) + vec2i(17, 5)).x));
	} else if (material == WATER) {
		let pixel = abs(change.xy) + abs(change.zw);
		// clear water is a deep green; a river that carries mud or lime (extra) shows the color the model gives it
		light = water(place, max(pixel.x, pixel.y), reached, select(vec3f(0.013, 0.030, 0.029), painted * 0.28, extra > 0.9));
	} else if (material == FRONT) {
		light = front(painted, laid, extra * 31.875, place, flat_normal, around, reached, abs(change.xy) + abs(change.zw));
	} else if (material == LAMP) {
		light = painted * (light_around(around, flat_normal) + vec3f(0.6, 0.5, 0.36));
	} else {
		let above = select(extra * 16.0, 9.0, ground);
		var surface = made_of(material, painted, laid, flat_normal, above, extra * 0.5 * TURN, change);
		if (ground) {
			// paving bends about flat ground: turned with the slope it lies on
			surface.normal = normalize(surface.normal + flat_normal - vec3f(0.0, 1.0, 0.0));
		}
		light = lit(surface, place, around, reached);
	}
	return light;
}
`

// a square's own faces: twenty bytes a corner, drawn as they lie in the file
export const FACES_SHADER = LIGHT + MATERIALS + `
@group(0) @binding(7) var<storage, read> corners: array<u32>;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) normal: vec3f,
	@location(2) color: vec3f,
	@location(3) extra: f32,
	@location(4) @interpolate(flat) material: u32,
}

@vertex fn faces_vertex(@builtin(vertex_index) index: u32) -> Corner {
	let at = 5u * index;
	let turned = corners[at + 3u];
	let painted = corners[at + 4u];
	var corner: Corner;
	corner.place = vec3f(bitcast<f32>(corners[at]), bitcast<f32>(corners[at + 1u]), bitcast<f32>(corners[at + 2u]));
	corner.material = painted >> 24u;
	corner.position = frame.view * vec4f(corner.place - frame.eye.xyz, 1.0);
	corner.normal = unpack4x8snorm(turned).xyz;
	// two walls back to back in one plane: the one that looks away from the eye lies a hair behind the other, or they flicker
	corner.position.z *= select(1.0, 0.99999, dot(corner.normal, corner.place - frame.eye.xyz) > 0.0);
	corner.color = linear_of(unpack4x8unorm(painted).rgb);
	corner.extra = f32(turned >> 24u) / 255.0;
	return corner;
}

fn face_seen(corner: Corner) -> vec4f {
	let normal = normalize(corner.normal);
	// a street's rows run across it on a hill too, they do not turn with the slope as a roof's do
	let laid = laid_on(corner.place, select(normal, vec3f(0.0, 1.0, 0.0), is_paving(corner.material) && normal.y > 0.5));
	let light = shown(corner.material, corner.color, corner.place, normal, laid, vec4f(dpdx(laid.at), dpdy(laid.at)), corner.extra, 0u);
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

@fragment fn faces_fragment(corner: Corner) -> @location(0) vec4f {
	return face_seen(corner);
}

// the smallest faces, thinned out dot by dot towards where they end (frame.fade)
@fragment fn fading_faces_fragment(corner: Corner) -> @location(0) vec4f {
	let seen = face_seen(corner);
	if (faded(corner.place, 0.0) > dither(corner.position.xy)) {
		discard;
	}
	return seen;
}
`

// faces with a picture: twenty bytes a corner as FACES has them, and where on the picture it lies, two numbers of 16 bits. The picture's
// fourth number: how much of a lit window is there at night, or, of trees far away, whether a leaf is there.
// frame.piece: x and y the metres from the eye between which its second picture goes over into its first, z from where on it is seen at all
export const PICTURED_SHADER = LIGHT + MATERIALS + `
@group(0) @binding(7) var<storage, read> corners: array<u32>;
@group(0) @binding(8) var<storage, read> spots: array<u32>;
@group(0) @binding(9) var from_afar: texture_2d<f32>;
@group(0) @binding(10) var from_near: texture_2d<f32>;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) normal: vec3f,
	@location(2) color: vec3f,
	// 1 where a window behind it is lit at night
	@location(3) lamp: f32,
	@location(4) @interpolate(flat) material: u32,
	@location(5) spot: vec2f,
}

@vertex fn pictured_vertex(@builtin(vertex_index) index: u32) -> Corner {
	let at = 5u * index;
	let turned = corners[at + 3u];
	let painted = corners[at + 4u];
	var corner: Corner;
	corner.place = vec3f(bitcast<f32>(corners[at]), bitcast<f32>(corners[at + 1u]), bitcast<f32>(corners[at + 2u]));
	corner.position = frame.view * vec4f(corner.place - frame.eye.xyz, 1.0);
	corner.normal = unpack4x8snorm(turned).xyz;
	corner.color = linear_of(unpack4x8unorm(painted).rgb);
	corner.lamp = f32(turned >> 24u) / 255.0;
	corner.material = painted >> 24u;
	corner.spot = unpack2x16unorm(spots[index]);
	return corner;
}

// the picture's dots drawn together as the pixel wants them, evenly from one size to the next
fn halvings_of(change: vec4f, size: vec2f) -> f32 {
	return max(0.0, 0.5 * log2(max(length(change.xy * size) * length(change.zw * size), 0.000001)));
}

fn pictured_seen(corner: Corner, change: vec4f, laid_change: vec4f, laid: Laid) -> vec3f {
	let away = distance(corner.place, frame.eye.xyz);
	let halvings = halvings_of(change, vec2f(textureDimensions(from_afar)));
	let afar = mix(textureSampleLevel(from_afar, picture_sampler, corner.spot, floor(halvings)), textureSampleLevel(from_afar, picture_sampler, corner.spot, floor(halvings) + 1.0), fract(halvings));
	// the picture for close by has fewer dots: only the shade is in it, the stone itself is drawn (shown)
	let fewer = halvings_of(change, vec2f(textureDimensions(from_near)));
	let near = mix(textureSampleLevel(from_near, picture_sampler, corner.spot, floor(fewer)), textureSampleLevel(from_near, picture_sampler, corner.spot, floor(fewer) + 1.0), fract(fewer));
	let seen = mix(near, afar, clamp((away - frame.piece.x) / max(frame.piece.y - frame.piece.x, 0.001), 0.0, 1.0));
	let painted = linear_of(seen.rgb) * corner.color;
	let normal = normalize(corner.normal);
	var light = vec3f(0.0);
	if (corner.material == GLASS) {
		light = lit(Surface(painted, normal, 0.85, 0.05), corner.place, around_at(corner.place, normal), sun_share(corner.place, normal));
	} else {
		light = shown(corner.material, painted, corner.place, normal, laid, laid_change, 0.0, 0u);
	}
	return light;
}

@fragment fn pictured_fragment(corner: Corner) -> @location(0) vec4f {
	let laid = laid_on(corner.place, normalize(corner.normal));
	let light = pictured_seen(corner, vec4f(dpdx(corner.spot), dpdy(corner.spot)), vec4f(dpdx(laid.at), dpdy(laid.at)), laid);
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

// a layer thinned out dot by dot towards where it ends (frame.fade)
@fragment fn fading_pictured_fragment(corner: Corner) -> @location(0) vec4f {
	let laid = laid_on(corner.place, normalize(corner.normal));
	let light = pictured_seen(corner, vec4f(dpdx(corner.spot), dpdy(corner.spot)), vec4f(dpdx(laid.at), dpdy(laid.at)), laid);
	if (faded(corner.place, 0.0) > dither(corner.position.xy)) {
		discard;
	}
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

// a tree far away: its picture on cards, seen from both sides, the light round it as a crown has it. Its colour is twice the corner's
@fragment fn cards_fragment(corner: Corner) -> @location(0) vec4f {
	let halvings = halvings_of(vec4f(dpdx(corner.spot), dpdy(corner.spot)), vec2f(textureDimensions(from_afar)));
	let seen = mix(textureSampleLevel(from_afar, picture_sampler, corner.spot, floor(halvings)), textureSampleLevel(from_afar, picture_sampler, corner.spot, floor(halvings) + 1.0), fract(halvings));
	if (seen.a < 0.4 || clamp((distance(corner.place, frame.eye.xyz) - 0.94 * frame.piece.z) / max(0.06 * frame.piece.z, 0.001), 0.0, 1.0) <= dither(corner.position.xy)) {
		discard;
	}
	let normal = normalize(corner.normal);
	let reached = sun_share(corner.place, frame.sun.xyz);
	let painted = linear_of(seen.rgb) * corner.color * 1.6;
	let light = painted * (light_around(around_at(corner.place, normal), normal) + frame.sun_light.rgb * reached * (0.3 + 0.55 * max(dot(normal, frame.sun.xyz), 0.0)));
	return to_screen(through_air(light, corner.place), corner.position.xy);
}
`

const THINGS = `
@group(0) @binding(7) var<storage, read> part_corners: array<u32>;
@group(0) @binding(8) var<storage, read> placed: array<u32>;
@group(0) @binding(9) var<storage, read> chosen: array<u32>;
@group(0) @binding(10) var twigs: texture_2d<f32>;
` + PLACING + TWIGS + CLEAR_ROAD

// the models placed many times: forty bytes a corner of the model, forty a thing, and the numbers of the things to draw. Two
// sources share it: Metal's translation takes at most 64 functions in one
const PLACED_PARTS = LIGHT + MATERIALS + THINGS + `
struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) normal: vec3f,
	@location(2) color: vec3f,
	@location(3) own: vec3f,
	@location(4) extra: f32,
	@location(5) @interpolate(flat) material: u32,
	@location(6) @interpolate(flat) seed: u32,
	@location(7) @interpolate(flat) turn: vec2f,
	@location(8) @interpolate(flat) size: vec2f,
	// the light of the lamps over goods in a window: the first of the thing's colours
	@location(9) @interpolate(flat) lamps: vec3f,
	// a plant's face: where it lies on the plants' picture (0 to 1), and what it is (1 a twig's card, 2 bark or a closed
	// wall of leaves, 3 a twig on such a wall: no light comes to it from behind; from 4 on a tree's branch and its cards, see cut_off)
	@location(10) picture: vec3f,
	// how far the thing has faded
	@location(11) @interpolate(flat) gone: f32,
	// how high over its foot a plant's leaves begin
	@location(12) @interpolate(flat) begins: f32,
}

@vertex fn parts_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let number = chosen[instance + u32(frame.eye.w)];
	let thing = number * 10u;
	let at = index * 10u;
	let there = stood(at, thing);
	let painted = part_corners[at + 8u];
	let slot = painted >> 24u;
	var corner: Corner;
	corner.position = frame.view * vec4f(there.place - frame.eye.xyz, 1.0);
	corner.place = there.place;
	corner.normal = there.normal;
	corner.own = there.own;
	corner.color = linear_of(unpack4x8unorm(select(painted, placed[thing + 5u + max(slot, 1u)], slot > 0u)).rgb);
	corner.extra = f32(part_corners[at + 7u] >> 24u) / 255.0;
	corner.material = part_corners[at + 9u] & 255u;
	corner.seed = number;
	let turned = bitcast<f32>(placed[thing + 3u]);
	corner.turn = vec2f(cos(turned), sin(turned));
	corner.size = vec2f(f32(placed[thing + 4u] & 65535u), f32(placed[thing + 4u] >> 16u)) / 2000.0;
	corner.lamps = linear_of(unpack4x8unorm(placed[thing + 6u]).rgb);
	corner.begins = leaves_begin(thing);
	corner.gone = faded(vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]), bitcast<f32>(placed[thing + 2u])), corner.size.y);
	if (corner.gone >= 1.0) {
		// nothing of it is drawn: all its corners behind the farthest
		corner.position = vec4f(0.0, 0.0, 2.0, 1.0);
	}
	corner.picture = unpack4x8unorm(part_corners[at + 9u]).yzw * vec3f(255.0 / 256.0, 255.0 / 256.0, 255.0);
	return corner;
}

`

export const PARTS_SHADER = PLACED_PARTS + `
@fragment fn parts_fragment(corner: Corner) -> @location(0) vec4f {
	let normal = normalize(corner.normal);
	let laid = laid_on(corner.own, normal);
	let change = vec4f(dpdx(laid.at), dpdy(laid.at));
	// a shop's glass is laid over its goods afterwards (shop_glass_fragment)
	if (left_out(corner.position.xy) || corner.gone > dither(corner.position.xy) || (corner.material == GLASS && corner.extra > 0.75)) {
		discard;
	}
	var light = vec3f(0.0);
	if (corner.material == GLASS && abs(normal.y) < 0.5) {
		let along = vec3f(corner.turn.x, 0.0, -corner.turn.y);
		light = glass(corner.extra, corner.seed, vec2f(dot(corner.own, along), corner.own.y), corner.size, normalize(corner.place - frame.eye.xyz), normal, along, around_at(corner.place, normal), vec2f(0.0));
	} else {
		light = shown(corner.material, corner.color, corner.place, normal, laid, change, 0.55, corner.seed);
	}
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

// a plant: its twigs have holes between the leaves, and the sun comes through a leaf from behind. extra: how much of the
// light reaches it, less inside a crown
const TWIG_BARK = vec3f(0.105, 0.082, 0.064);
@fragment fn leaves_fragment(corner: Corner) -> @location(0) vec4f {
	let normal = normalize(corner.normal);
	let turned = cross(dpdx(corner.own), dpdy(corner.own));
	let card = normalize(turned + vec3f(0.0, 0.000000001, 0.0));
	let leafy = corner.material == LEAVES;
	let drawn = corner.picture.z > 0.5;
	let closed = abs(corner.picture.z - 2.0) < 0.5 || is_bark(corner.picture);
	let on_wall = (corner.picture.z > 1.5 && !on_branch(corner.picture)) || is_bark(corner.picture);
	let laid = laid_on(corner.own, select(normal, card, leafy));
	let change = vec4f(dpdx(laid.at), dpdy(laid.at));
	let pixel = max(abs(change.x) + abs(change.z), abs(change.y) + abs(change.w));
	let twig = twig_at(corner.picture.xy, vec4f(dpdx(corner.picture.xy), dpdy(corner.picture.xy)));
	// a card seen along its own face would be a streak: it thins out
	let flat_way = normalize(cross(dpdx(corner.place), dpdy(corner.place)) + vec3f(0.0, 0.000000001, 0.0));
	let to_eye = normalize(frame.eye.xyz - corner.place);
	let seen_side = select(-flat_way, flat_way, dot(flat_way, to_eye) > 0.0);
	let edge_on = !closed && dot(seen_side, to_eye) < 0.17;
	let there = (drawn && (closed || (twig.a >= 0.5 && !edge_on))) || (!drawn && leaf_there(laid.at, corner.extra, pixel));
	if ((leafy && (!there || cut_off(corner.own, corner.picture, corner.begins, corner.size.y))) || left_out(corner.position.xy) || corner.gone > dither(corner.position.xy)) {
		discard;
	}
	var light = vec3f(0.0);
	if (leafy) {
		let own = chance(vec2i(floor(laid.at / 0.11)) + vec2i(i32(corner.seed) * 31, 5));
		let green = corner.color * mix(vec3f(0.84, 0.95, 1.08), vec3f(1.10, 1.03, 0.80), twig.g);
		let painted = mix(green, TWIG_BARK, twig.b) * twig.r * 2.0;
		let color = select(corner.color * mix(vec3f(0.78, 0.84, 0.80), vec3f(1.20, 1.14, 0.90), own.x), painted, drawn);
		let around = around_at(corner.place, normal);
		let reached = sun_share(corner.place + normal * select(0.25, 0.12, on_wall), frame.sun.xyz);
		// a closed body turns from the sun into its own shade little by little, and its twigs with it
		let to_sun = dot(normal, frame.sun.xyz);
		// each card catches the light its own way, so one is told from another by light and shade, not by its outline
		let card_to_sun = dot(normalize(normal + seen_side * 0.7), frame.sun.xyz);
		let facing = select(0.3 + 0.75 * max(card_to_sun, 0.0), 0.35 * smoothstep(0.0, 0.45, to_sun) + 0.65 * max(to_sun, 0.0), on_wall);
		// a leaf the sun reaches from the side one does not see glows yellow-green
		let through = select(max(-dot(seen_side, frame.sun.xyz), 0.0) * (1.0 - twig.b), 0.0, on_wall || !drawn);
		let behind = pow(max(dot(-to_eye, frame.sun.xyz), 0.0), 3.0) * select(1.0, 0.0, on_wall) * (1.0 - twig.b);
		// less deep inside a crown than the card says: its air lets light in; and clusters of leaves differ
		let inner = select(select(1.0, corner.extra, drawn), mix(corner.extra, 1.0, 0.2), drawn && !on_wall);
		let clump = select(1.0, 0.80 + 0.40 * own.x, drawn && !on_wall);
		let bark = is_bark(corner.picture);
		light = color * inner * clump * (light_around(around, normal) + frame.sun_light.rgb * reached * select(facing, max(dot(normal, frame.sun.xyz), 0.0), bark)) + color * vec3f(1.5, 1.6, 0.5) * frame.sun_light.rgb * reached * (behind * 0.5 + through * 0.4);
	} else {
		light = shown(corner.material, corner.color, corner.place, normal, laid, change, 0.55, corner.seed);
	}
	return to_screen(through_air(light, corner.place), corner.position.xy);
}
`

export const GOODS_SHADER = PLACED_PARTS + `
// goods in a shop's window, and the room behind them: lit by the shop's lamps from above and in front, and by what light
// the street sends in through the pane
@fragment fn goods_fragment(corner: Corner) -> @location(0) vec4f {
	let normal = normalize(corner.normal);
	let laid = laid_on(corner.own, normal);
	let change = vec4f(dpdx(laid.at), dpdy(laid.at));
	let along = vec3f(corner.turn.x, 0.0, -corner.turn.y);
	let outward = vec3f(corner.turn.y, 0.0, corner.turn.x);
	let day = light_around(around_at(corner.place + outward * 1.4, outward), outward);
	var light = vec3f(0.0);
	if (corner.material == ROOM) {
		let way = normalize(corner.place - frame.eye.xyz);
		light = room_beyond(corner.seed, vec2f(dot(corner.own, along), corner.own.y), corner.size, vec3f(dot(way, along), way.y, -dot(way, outward)), day);
	} else if (corner.material == LAMP) {
		light = corner.color * corner.lamps * 4.0;
	} else {
		let surface = made_of(corner.material, corner.color, laid, normal, 9.0, 0.0, change);
		let front = max(dot(normal, outward), 0.0);
		light = surface.color * (day * (0.20 + 0.50 * front) + corner.lamps * (0.35 + 0.45 * max(normal.y, 0.0) + 0.40 * front));
	}
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

// a shop's glass over its goods: near by only what it mirrors, laid over what is behind it; from SHOWN_TO metres on no goods
// are drawn, and it is the whole picture of a shop
const SHOWN_FROM = 26.0;
const SHOWN_TO = 34.0;
@fragment fn shop_glass_fragment(corner: Corner) -> @location(0) vec4f {
	let normal = normalize(corner.normal);
	if (corner.material != GLASS || corner.extra <= 0.75 || abs(normal.y) > 0.5 || corner.gone > dither(corner.position.xy)) {
		discard;
	}
	let along = vec3f(corner.turn.x, 0.0, -corner.turn.y);
	let pane = pane_of(corner.extra, corner.seed, vec2f(dot(corner.own, along), corner.own.y), corner.size, normalize(corner.place - frame.eye.xyz), normal, along, around_at(corner.place, normal), vec2f(0.0));
	let whole = smoothstep(SHOWN_FROM * frame.cell.w, SHOWN_TO * frame.cell.w + 0.01, distance(corner.place, frame.eye.xyz));
	let mirrored = to_screen(through_air(pane.mirrored, corner.place), corner.position.xy).rgb;
	let all = to_screen(through_air(pane.inside * (1.0 - pane.mirror) + pane.mirrored * pane.mirror, corner.place), corner.position.xy).rgb;
	return vec4f(mix(mirrored * pane.mirror, all, whole), mix(pane.mirror, 1.0, whole));
}
`

// A window or a door from afar: a flat face 2 cm inside its hole. The recess is worked out as if it were there: the eye's
// ray goes on into the wall to the frame, or meets the hole's side first.
export const PANES_SHADER = LIGHT + MATERIALS + `
@group(0) @binding(7) var<storage, read> placed: array<u32>;
@group(0) @binding(8) var<storage, read> chosen: array<u32>;
// for each part eight numbers: what it is (0 window, 1 door, 2 walled up, 3 shop window, 4 a plain leaf), panes across, panes up, its
// frame's width; then how far out of its wall it lies, its frame round the opening (0: it stands in a hole, the frame in it)
@group(0) @binding(9) var<storage, read> looks: array<vec4f>;
// the depth tells two faces apart that are this many times the distance squared from each other: what lies on a wall is drawn so much
// nearer, or the wall would show through it far away
const TOLD_APART = 0.0000008;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) at: vec2f,
	@location(2) @interpolate(flat) number: u32,
	// how much of it shows while the window's model fades away
	@location(3) @interpolate(flat) come: f32,
}

@vertex fn panes_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let number = chosen[instance + u32(frame.eye.w)];
	let thing = number * 10u;
	let turn = bitcast<f32>(placed[thing + 3u]);
	let size = vec2f(f32(placed[thing + 4u] & 65535u), f32(placed[thing + 4u] >> 16u)) / 2000.0;
	let right = index == 1u || index == 2u || index == 4u;
	let high = index == 2u || index == 4u || index == 5u;
	let part = placed[thing + 5u] >> 16u;
	let out = looks[part * 2u + 1u].x;
	let edge = select(0.0, looks[part * 2u].w, out > 0.0);
	let foot = vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]), bitcast<f32>(placed[thing + 2u]));
	// from here on its wall is whole (city_pack.js; whole_walls.py says which windows), and what lay in a hole lies on it
	let afar = placed[thing + 6u] >> 24u == 2u && frame.fade.z > 0.0 && distance(foot, frame.eye.xyz) > frame.fade.z;
	let laid = out > 0.0 || afar;
	var corner: Corner;
	corner.at = vec2f(select(-0.5 * size.x - edge, 0.5 * size.x + edge, right), select(-edge, size.y + edge, high));
	corner.place = foot + vec3f(0.0, corner.at.y, 0.0) + vec3f(cos(turn), 0.0, -sin(turn)) * corner.at.x + vec3f(sin(turn), 0.0, cos(turn)) * select(select(-0.02, 0.02, afar), out, out > 0.0);
	corner.position = frame.view * vec4f(mix(corner.place, frame.eye.xyz, select(0.0, min(TOLD_APART * distance(corner.place, frame.eye.xyz), 0.5), laid)) - frame.eye.xyz, 1.0);
	corner.number = number;
	corner.come = faded(foot, size.y);
	if (frame.fade.y > 0.0 && corner.come <= 0.0) {
		corner.position = vec4f(0.0, 0.0, 2.0, 1.0);
	}
	return corner;
}

fn pane_seen(corner: Corner) -> vec4f {
	let change = vec4f(dpdx(corner.at), dpdy(corner.at));
	let pixel = max(abs(change.xy) + abs(change.zw), vec2f(0.0005));
	let thing = corner.number * 10u;
	let turn = bitcast<f32>(placed[thing + 3u]);
	let size = vec2f(f32(placed[thing + 4u] & 65535u), f32(placed[thing + 4u] >> 16u)) / 2000.0;
	let part = placed[thing + 5u] >> 16u;
	let look = looks[part * 2u];
	let on_wall = looks[part * 2u + 1u].x > 0.0;
	let deep = select(f32(placed[thing + 5u] & 65535u) / 2000.0, 0.0, on_wall);
	let along = vec3f(cos(turn), 0.0, -sin(turn));
	let normal = vec3f(sin(turn), 0.0, cos(turn));
	let way = normalize(corner.place - frame.eye.xyz);
	let wall_color = linear_of(unpack4x8unorm(placed[thing + 6u]).rgb);
	let frame_color = linear_of(unpack4x8unorm(placed[thing + 7u]).rgb);
	let leaf_color = linear_of(unpack4x8unorm(placed[thing + 9u]).rgb);
	let around = around_at(corner.place, normal);
	let reached = sun_share(corner.place + normal * 0.03, normal);
	let half_size = 0.5 * size + select(0.0, look.w, on_wall);
	let inwards = max(-dot(way, normal), 0.05);
	let deeper = corner.at - vec2f(0.0, 0.5 * size.y) + vec2f(dot(way, along), way.y) * (deep / inwards);
	let shows = within(deeper.x, half_size.x, pixel.x) * within(deeper.y, half_size.y, pixel.y);
	// the sun comes to the frame through the hole: where its ray leaves the wall says whether the lintel or a side stands in its way
	let sunwards = vec2f(dot(frame.sun.xyz, along), frame.sun.y) * (deep / max(dot(frame.sun.xyz, normal), 0.05));
	let sunny = reached * within(deeper.x + sunwards.x, half_size.x, pixel.x) * within(deeper.y + sunwards.y, half_size.y, pixel.y);
	let shaded = Around(around.light * select(0.75, 1.0, on_wall), around.side);
	let side_face = select(vec3f(0.0, -sign(deeper.y), 0.0), along * -sign(deeper.x), abs(deeper.x) > half_size.x);
	let side_light = wall_color * (frame.sun_light.rgb * reached * max(dot(side_face, frame.sun.xyz), 0.0) + light_around(shaded, side_face));
	let inner = max(half_size - vec2f(look.w), vec2f(0.02));
	let grid = look.yz;
	let place_in = (deeper / (2.0 * inner) + vec2f(0.5)) * grid;
	let bars = max(joint(place_in.x, 0.07 * grid.x / (2.0 * inner.x), pixel.x * grid.x / (2.0 * inner.x)), joint(place_in.y, 0.03 * grid.y / (2.0 * inner.y), pixel.y * grid.y / (2.0 * inner.y)));
	let opened = within(deeper.x, inner.x, pixel.x) * within(deeper.y, inner.y, pixel.y);
	var body = vec3f(0.0);
	if (look.x == 0.0 || look.x == 3.0) {
		let foot = step(corner.at.y, select(0.45, 0.2, on_wall)) * step(2.5, look.x);
		body = mix(lit(Surface(frame_color, normal, 0.3, 0.03), corner.place, shaded, sunny), glass(step(2.5, look.x), corner.number, vec2f(deeper.x, deeper.y + half_size.y), size, way, normal, along, around, vec2f(0.0)), opened * (1.0 - bars) * (1.0 - foot));
	} else if (look.x == 1.0 || look.x == 4.0) {
		// a door: its leaves darker in their joints, a light of glass over it; what lies on a wall has its frame round the leaves
		let glazed = step(0.78, corner.at.y / size.y) * opened * step(look.x, 1.5);
		let leaf = lit(Surface(mix(frame_color, leaf_color * (1.0 - 0.35 * bars * opened), select(1.0, opened, on_wall)), normal, 0.3, 0.03), corner.place, shaded, sunny);
		body = mix(leaf, glass(0.5, corner.number, vec2f(deeper.x, deeper.y + half_size.y), size, way, normal, along, around, vec2f(0.0)), glazed * (1.0 - bars) * 0.9);
	} else {
		body = lit(Surface(wall_color * 0.92, normal, 0.0, 0.0), corner.place, shaded, sunny);
	}
	return to_screen(through_air(mix(side_light, body, shows), corner.place), corner.position.xy);
}

@fragment fn panes_fragment(corner: Corner) -> @location(0) vec4f {
	return pane_seen(corner);
}

// those that come while the window's own model goes: each takes the pixels the other leaves
@fragment fn fading_panes_fragment(corner: Corner) -> @location(0) vec4f {
	let seen = pane_seen(corner);
	if (corner.come <= dither(corner.position.xy)) {
		discard;
	}
	return seen;
}
`

const PIECE_CORNER = `
struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) normal: vec3f,
	@location(2) color: vec3f,
	// on the piece itself: its patterns turn with it
	@location(3) own: vec3f,
	@location(4) own_normal: vec3f,
	@location(5) uv: vec2f,
	@location(6) @interpolate(flat) material: u32,
}
`

// what the game stands in the city: gates and coins
export const PIECES_SHADER = LIGHT + MATERIALS + PIECE_CORNER + `
@vertex fn pieces_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) color: vec3f, @location(3) material: f32) -> Corner {
	let there = frame.model * vec4f(position, 1.0);
	var corner: Corner;
	corner.position = frame.view * vec4f(there.xyz - frame.eye.xyz, 1.0);
	corner.place = there.xyz;
	corner.normal = (frame.model * vec4f(normal, 0.0)).xyz;
	corner.color = linear_of(color);
	corner.own = position * length(frame.model[0].xyz);
	corner.own_normal = normal;
	corner.uv = vec2f(0.0);
	corner.material = u32(material);
	return corner;
}

@fragment fn pieces_fragment(corner: Corner) -> @location(0) vec4f {
	let normal = normalize(corner.normal);
	let laid = laid_on(corner.own, normalize(corner.own_normal));
	let change = vec4f(dpdx(laid.at), dpdy(laid.at));
	if (left_out(corner.position.xy)) {
		discard;
	}
	var surface = made_of(corner.material, corner.color, laid, normal, 9.0, 0.0, change);
	surface.gloss = max(surface.gloss, 0.7 * frame.piece.y);
	surface.mirror = max(surface.mirror, frame.piece.y);
	let outside = around_at(corner.place, normal);
	var light = lit(surface, corner.place, Around(outside.light * frame.piece.w, outside.side), sun_share(corner.place, normal));
	if (corner.material == LAMP) {
		light = corner.color * 2.2;
	}
	if (frame.fade.x > 0.0) {
		// lacquer over the paint: it mirrors sky and street
		let way = normalize(corner.place - frame.eye.xyz);
		let mirror = frame.fade.x * (0.04 + 0.96 * pow(1.0 - clamp(-dot(way, normal), 0.0, 1.0), 5.0));
		light = light * (1.0 - mirror) + mirrored_at(corner.place, reflect(way, normal), 0.10) * frame.piece.w * mirror;
	}
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

// a car's glass: its colour is what comes through, and it mirrors what is before it
@fragment fn glass_fragment(corner: Corner) -> @location(0) vec4f {
	let way = normalize(corner.place - frame.eye.xyz);
	let turned = normalize(corner.normal);
	let normal = select(turned, -turned, dot(turned, way) > 0.0);
	let mirror = 0.04 + 0.96 * pow(1.0 - clamp(-dot(way, normal), 0.0, 1.0), 5.0);
	let seen = to_screen(mirrored_at(corner.place, reflect(way, normal), 0.08) * frame.piece.w, corner.position.xy).rgb;
	let through = dot(corner.color, vec3f(0.3333)) * (1.0 - mirror);
	return vec4f(seen * mirror, 1.0 - through) * frame.sun.w;
}

// the soft shadow under a bird: dark in the middle, nothing at its edge (the disc's colour says how far in: 1 to 0)
@fragment fn blot_fragment(corner: Corner) -> @location(0) vec4f {
	return vec4f(0.0, 0.0, 0.0, corner.color.r * 0.6);
}
`

// an image shown as it is on a flat piece: the colour's red and green say where on it a corner lies
export const PICTURE_SHADER = FRAME + `
@group(0) @binding(1) var picture: texture_2d<f32>;
@group(0) @binding(2) var picture_sampler: sampler;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) at: vec2f,
}

@vertex fn picture_vertex(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) color: vec3f, @location(3) material: f32) -> Corner {
	var corner: Corner;
	corner.position = frame.view * vec4f((frame.model * vec4f(position, 1.0)).xyz - frame.eye.xyz, 1.0);
	corner.at = color.xy;
	return corner;
}

@fragment fn picture_fragment(corner: Corner) -> @location(0) vec4f {
	return vec4f(textureSample(picture, picture_sampler, corner.at).rgb, 1.0);
}
`

// the shade under a parked car, which holds it on the ground when no sun does: a soft rim round a dark middle, as large as the car
// (frame.fade.xy)
export const UNDER_SHADER = FRAME + `
@group(0) @binding(1) var<storage, read> placed: array<u32>;
@group(0) @binding(2) var<storage, read> chosen: array<u32>;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) dark: f32,
}

@vertex fn under_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let thing = chosen[instance + u32(frame.eye.w)] * 10u;
	let turn = bitcast<f32>(placed[thing + 3u]);
	let cell = index / 6u;
	let turning = index % 6u;
	let column = cell % 3u + select(0u, 1u, turning == 1u || turning == 2u || turning == 4u);
	let row = cell / 3u + select(0u, 1u, turning == 2u || turning == 4u || turning == 5u);
	let around = 0.5 * frame.fade.xy;
	let reach = vec2f(select(around.x - 0.35, around.x + 0.12, column == 0u || column == 3u), select(around.y - 0.35, around.y + 0.12, row == 0u || row == 3u));
	let at = vec2f(select(-reach.x, reach.x, column > 1u), select(-reach.y, reach.y, row > 1u));
	var corner: Corner;
	corner.position = frame.view * vec4f(vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]) + 0.03, bitcast<f32>(placed[thing + 2u])) + vec3f(cos(turn), 0.0, -sin(turn)) * at.x + vec3f(sin(turn), 0.0, cos(turn)) * at.y - frame.eye.xyz, 1.0);
	corner.dark = select(0.0, 1.0, (column == 1u || column == 2u) && (row == 1u || row == 2u));
	return corner;
}

@fragment fn under_fragment(corner: Corner) -> @location(0) vec4f {
	return vec4f(0.0, 0.0, 0.0, corner.dark * 0.72);
}
`

// the sky behind everything, one triangle over the whole picture just before the farthest depth, so only the pixels nothing
// covers are worked out; frame.view here is the way back, from the screen to the world's directions
export const SKY_SHADER = LIGHT + `
// thin high clouds, for the sky itself alone
fn clouds(way: vec3f) -> f32 {
	let at = way.xz / max(way.y, 0.06) * 1.3;
	let cover = 0.5 * hills(at * vec2f(0.7, 1.6), 0.0) + 0.27 * hills(at * vec2f(1.9, 3.7) + vec2f(5.3, 1.7), 0.0) + 0.15 * hills(at * vec2f(4.3, 7.9), 0.0) + 0.08 * hills(at * 13.1, 0.0);
	return smoothstep(0.5, 0.82, cover) * smoothstep(0.02, 0.25, way.y);
}

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) way: vec3f,
}

@vertex fn sky_vertex(@builtin(vertex_index) index: u32) -> Corner {
	let across = select(-1.0, 3.0, index == 1u);
	let high = select(-1.0, 3.0, index == 2u);
	let way = frame.view * vec4f(across, high, 1.0, 1.0);
	var corner: Corner;
	corner.position = vec4f(across, high, 0.0, 1.0);
	corner.way = way.xyz / way.w;
	return corner;
}

@fragment fn sky_fragment(corner: Corner) -> @location(0) vec4f {
	let way = normalize(corner.way);
	let cloud = clouds(way);
	let white = frame.sky_light.rgb * vec3f(1.9, 1.75, 1.6) + frame.sun_light.rgb * 0.10;
	let air = mix(sky_at(way), white, cloud * 0.75);
	// well under the horizon it shows only through hair-fine gaps between two pieces of the ground: about as dark as a street, or
	// they would glitter
	let street = (frame.sky_light.rgb + frame.sun_light.rgb * frame.sun.y) * 0.13;
	return to_screen(mix(air, street, smoothstep(0.06, 0.14, -way.y)), corner.position.xy);
}
`

// what throws a shadow, drawn into a depth_only target: frame.view is the light's own matrix. No map is bound: a map cannot be
// read while it is drawn
export const FACES_CASTER = FRAME + `
@group(0) @binding(1) var<storage, read> corners: array<u32>;

@vertex fn faces_caster(@builtin(vertex_index) index: u32) -> @builtin(position) vec4f {
	let at = 5u * index;
	return frame.view * vec4f(bitcast<f32>(corners[at]), bitcast<f32>(corners[at + 1u]), bitcast<f32>(corners[at + 2u]), 1.0);
}
`

export const PARTS_CASTER = FRAME + `
@group(0) @binding(1) var<storage, read> part_corners: array<u32>;
@group(0) @binding(2) var<storage, read> placed: array<u32>;
@group(0) @binding(3) var<storage, read> chosen: array<u32>;
@group(0) @binding(4) var twigs: texture_2d<f32>;
@group(0) @binding(5) var picture_sampler: sampler;
` + PLACING + CHANCE + TWIGS + CLEAR_ROAD + `
struct Corner {
	@builtin(position) position: vec4f,
	@location(0) own: vec3f,
	@location(1) extra: f32,
	@location(2) @interpolate(flat) material: u32,
	@location(3) picture: vec3f,
	@location(4) @interpolate(flat) begins: f32,
	@location(5) @interpolate(flat) high: f32,
}

@vertex fn parts_caster(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let at = index * 10u;
	let thing = chosen[instance + u32(frame.eye.w)] * 10u;
	let there = stood(at, thing);
	var corner: Corner;
	corner.begins = leaves_begin(thing);
	corner.high = f32(placed[thing + 4u] >> 16u) / 2000.0;
	corner.position = frame.view * vec4f(there.place, 1.0);
	corner.own = there.own;
	corner.extra = f32(part_corners[at + 7u] >> 24u) / 255.0;
	corner.material = part_corners[at + 9u] & 255u;
	corner.picture = unpack4x8unorm(part_corners[at + 9u]).yzw * vec3f(255.0 / 256.0, 255.0 / 256.0, 255.0);
	return corner;
}

// a twig's card throws the shadow of its leaves, all else its own
@fragment fn leaves_caster(corner: Corner) {
	let card = normalize(cross(dpdx(corner.own), dpdy(corner.own)) + vec3f(0.0, 0.000000001, 0.0));
	let along = select(normalize(vec3f(card.z, 0.0, 0.00001 - card.x)), vec3f(1.0, 0.0, 0.0), abs(card.y) > 0.985);
	let at = vec2f(dot(corner.own, along), dot(corner.own, cross(card, along)));
	let pixel = max(abs(dpdx(at.x)) + abs(dpdy(at.x)), abs(dpdx(at.y)) + abs(dpdy(at.y)));
	let twig = twig_at(corner.picture.xy, vec4f(dpdx(corner.picture.xy), dpdy(corner.picture.xy)));
	let drawn = corner.picture.z > 0.5;
	let there = (drawn && (abs(corner.picture.z - 2.0) < 0.5 || is_bark(corner.picture) || twig.a >= 0.5)) || (!drawn && leaf_there(at, corner.extra, pixel));
	if (corner.material == 15u && (!there || cut_off(corner.own, corner.picture, corner.begins, corner.high))) {
		discard;
	}
}
`

export const PANES_CASTER = FRAME + `
@group(0) @binding(1) var<storage, read> placed: array<u32>;
@group(0) @binding(2) var<storage, read> chosen: array<u32>;

@vertex fn panes_caster(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> @builtin(position) vec4f {
	let thing = chosen[instance + u32(frame.eye.w)] * 10u;
	let turn = bitcast<f32>(placed[thing + 3u]);
	let size = vec2f(f32(placed[thing + 4u] & 65535u), f32(placed[thing + 4u] >> 16u)) / 2000.0;
	let right = select(-0.5, 0.5, index == 1u || index == 2u || index == 4u) * size.x;
	let high = select(0.0, 1.0, index == 2u || index == 4u || index == 5u) * size.y;
	let deep = f32(placed[thing + 5u] & 65535u) / 2000.0 + 0.08;
	return frame.view * vec4f(vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]) + high, bitcast<f32>(placed[thing + 2u])) + vec3f(cos(turn), 0.0, -sin(turn)) * right - vec3f(sin(turn), 0.0, cos(turn)) * deep, 1.0);
}
`

export const PIECES_CASTER = FRAME + `
@vertex fn pieces_caster(@location(0) position: vec3f, @location(1) normal: vec3f, @location(2) color: vec3f, @location(3) material: f32) -> @builtin(position) vec4f {
	return frame.view * frame.model * vec4f(position, 1.0);
}
`

// what drives: a row of forty bytes as a placed thing's, but its size is always one, and in the size's place stand how far its
// nose is up (radians) and, in the next number, its lamps (1 brakes, 2 left, 4 right, 8 its headlamps) under 256 times its own number
const MOVER_PLACING = `
// its material's number, and that with a wheel's mark over it; its axles, metres (tools/city/vehicles/cars/vinge.py)
const ENAMEL = 30u;
const ENAMEL_WHEEL = 286u;
const AXLE_HIGH = 0.36;
const AXLE_FRONT = 1.38;
const AXLE_BACK = -1.425;

fn stood(corner: u32, thing: u32) -> Stood {
	let turn = bitcast<f32>(placed[thing + 3u]);
	let nose = bitcast<f32>(placed[thing + 4u]);
	let across = bitcast<f32>(part_corners[corner]) + bitcast<f32>(part_corners[corner + 1u]);
	var up = bitcast<f32>(part_corners[corner + 2u]) + bitcast<f32>(part_corners[corner + 3u]) + bitcast<f32>(part_corners[corner + 4u]);
	var out = bitcast<f32>(part_corners[corner + 5u]) + bitcast<f32>(part_corners[corner + 6u]);
	var bent = unpack4x8snorm(part_corners[corner + 7u]).xyz;
	if ((part_corners[corner + 9u] & 65535u) == ENAMEL_WHEEL) {
		// a wheel of the driver's own car, turned round its axle; how far stands in the fourth colour's place
		let turned = bitcast<f32>(placed[thing + 9u]);
		let axle = vec2f(AXLE_HIGH, select(AXLE_BACK, AXLE_FRONT, out > 0.0));
		let round = mat2x2f(cos(turned), sin(turned), -sin(turned), cos(turned));
		let rim = axle + round * (vec2f(up, out) - axle);
		up = rim.x;
		out = rim.y;
		bent = vec3f(bent.x, round * bent.yz);
	}
	let along = way_along(turn);
	let ahead = way_out(turn) * cos(nose) + vec3f(0.0, sin(nose), 0.0);
	let upward = vec3f(0.0, cos(nose), 0.0) - way_out(turn) * sin(nose);
	var answer: Stood;
	answer.own = along * across + vec3f(0.0, up, 0.0) + way_out(turn) * out;
	answer.place = vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]), bitcast<f32>(placed[thing + 2u])) + along * across + upward * up + ahead * out;
	answer.normal = along * bent.x + upward * bent.y + ahead * bent.z;
	return answer;
}
`

// the lamps are the corners painted in the lamps' two colours (city/traffic_vehicles.py HEAD_LAMP, TAIL_LAMP): + across is its left
const MOVER_LAMPS = `
	let lamps = placed[thing + 5u] & 255u;
	let paint = painted & 16777215u;
	let at_front = slot == 0u && paint == 14737113u;
	let at_back = slot == 0u && paint == 856196u;
	let across_it = bitcast<f32>(part_corners[at]) + bitcast<f32>(part_corners[at + 1u]);
	let signals = (across_it > 0.1 && (lamps & 2u) != 0u) || (across_it < -0.1 && (lamps & 4u) != 0u);
	if ((at_front || at_back) && signals) {
		corner.material = 17u;
		corner.color = vec3f(1.5, 0.40, 0.008);
	} else if (at_back && (lamps & 1u) != 0u) {
		corner.material = 17u;
		corner.color = vec3f(1.05, 0.012, 0.008);
	} else if (at_back && (lamps & 8u) != 0u) {
		corner.material = 17u;
		corner.color = vec3f(0.34, 0.006, 0.004);
	} else if (at_front && (lamps & 8u) != 0u) {
		corner.material = 17u;
		corner.color = vec3f(4.6, 4.3, 3.7);
	}
`

// a source with one of its texts exchanged for another
function exchanged(source, from, to) {
	if (source.includes(from)) {
		return source.replace(from, () => to)
	} else {
		throw new Error(`city_shader.js: a mover's shader has no longer: ${from.slice(0, 60)}`)
	}
}

const STOOD = PLACING.slice(PLACING.indexOf("fn stood("))

// the driver's own car: its lacquer, glass and metal mirror the sky over a dark street. corner.extra says which surface (vinge.py SURFACES)
const MOVER_ENAMEL = `
	if (corner.material == ENAMEL) {
		let gaze = normalize(corner.place - frame.eye.xyz);
		let mirrored = reflect(gaze, normal);
		let slant = pow(1.0 - clamp(abs(dot(gaze, normal)), 0.0, 1.0), 4.0);
		let around = around_at(corner.place, normal);
		let sunny = sun_share(corner.place, normal);
		let street = light_around(around, mirrored);
		// the horizon as a sharp line in the lacquer, a little uneven along the car
		let over = 0.07 + 0.93 * smoothstep(-0.025, 0.04, mirrored.y - 0.13 - 0.05 * sin(11.0 * mirrored.z));
		let seen = mix(0.11 * street, sky_at(mirrored) * 0.78 + 0.32 * street, over);
		let strip = pow(max(0.0, 1.0 - abs(mirrored.y - 0.38 - 0.08 * mirrored.x) * 11.0), 3.0);
		let spark = sunny * pow(max(0.0, dot(mirrored, frame.sun.xyz)), 250.0);
		let shine = seen * (1.0 + strip * 0.8) + frame.sun_light.rgb * spark * 2.0;
		let base = corner.color * (light_around(around, normal) * 0.65 + frame.sun_light.rgb * sunny * max(0.0, dot(normal, frame.sun.xyz)) * 0.62);
		switch u32(corner.extra * 255.0 + 0.5) {
			// lacquer, its bright edges, carbon
			case 1u: { light = base * 0.66 + corner.color * (seen * 0.74 + vec3f(0.09)) + shine * (0.042 + 0.40 * slant); }
			case 2u: { light = base * 0.64 + corner.color * 0.37 + shine * 0.12; }
			case 3u: { light = base * 0.6 + seen * 0.021; }
			// the glass over the cabin, metal
			case 4u: { light = base * 0.2 + shine * (0.085 + 0.28 * slant) * vec3f(0.52, 0.74, 1.0); }
			case 5u: { light = base * 0.35 + shine * (corner.color * 0.68 + vec3f(0.032)); }
			// its lamps by day, the red mark
			case 6u: { light = vec3f(2.4, 4.8, 7.5); }
			case 7u: { light = vec3f(0.42, 0.003, 0.006); }
			case 8u: { light = vec3f(0.98, 0.003, 0.008); }
			// the mesh before its air intakes
			case 9u: {
				let at = vec2f(dot(corner.own, vec3f(corner.turn.x, 0.0, -corner.turn.y)), corner.own.y) * 57.0;
				let grid = abs(fract(vec2f(at.x + floor(at.y) * 0.5, at.y)) - 0.5);
				light = base * 0.25 + vec3f(0.014, 0.019, 0.023) * smoothstep(0.36, 0.49, max(grid.x, grid.y));
			}
			default: { light = base * 0.72; }
		}
	}
`

function mover_parts() {
	const placed = exchanged(PARTS_SHADER, STOOD, MOVER_PLACING)
	const sized = exchanged(placed, "vec2f(f32(placed[thing + 4u] & 65535u), f32(placed[thing + 4u] >> 16u)) / 2000.0", "vec2f(1.0)")
	const numbered = exchanged(sized, "corner.seed = number;", "corner.seed = placed[thing + 5u] >> 8u;")
	return exchanged(numbered, "\tcorner.picture = ", `${MOVER_LAMPS}\tcorner.picture = `)
}

export const MOVERS_SHADER = exchanged(mover_parts(), "\treturn to_screen(through_air(light, corner.place)", `${MOVER_ENAMEL}\treturn to_screen(through_air(light, corner.place)`)

export const MOVERS_CASTER = exchanged(PARTS_CASTER, STOOD, MOVER_PLACING)

export const UNDER_MOVERS_SHADER = exchanged(UNDER_SHADER, "vec3f(sin(turn), 0.0, cos(turn)) * at.y", "(vec3f(sin(turn), 0.0, cos(turn)) * cos(bitcast<f32>(placed[thing + 4u])) + vec3f(0.0, sin(bitcast<f32>(placed[thing + 4u])), 0.0)) * at.y")

// who walks, runs or cycles: a row as a vehicle's, but in the nose's place stand the phase of the gait (16 bits: 0 to 1 a pair of
// steps, or five turns of a bicycle's wheels), how much of it shows (8 bits: 0 stands, 255 goes) and the size (8 bits: 0.5 to 1.2 of
// the model's 1.75 metres; for a bicycle how far its front points up, -0.3 to 0.3 radians). A corner's limb is the first byte of its
// picture. Its upper half is the kind: 0 walks, 1 runs, 2 a bicycle. Its lower half: 0 body and head, 1 left thigh, 2 left shin and
// foot, 3 and 4 the right ones, 5 left upper arm, 6 left forearm and hand, 7 and 8 the right ones; left is at + across; and 9 what
// keeps to the ground beside one who walks (a pram); of a bicycle 9 and 10 its wheels, 11 its crank, 12 and 13 its pedals. Each limb
// is turned in the plane (out, up) round its joint. A foot that stands holds the ground with its heel while its toes are up and with
// its toes once its heel rises, and goes back as fast as the body goes on, so it does not slide; how far it is tipped is drawn by hand.
// That gives the ankle; the knee lies where thigh and shin meet, ahead. In the swing the ankle goes from where it left the ground to
// where it comes back. build/scratch/1223-6/polish/walkers/models/walk_gait.py does the same sums and wrote these numbers
const WALKER_PLACING = `
const GAIT_HIP = vec2f(0.0000, 0.9300);
const GAIT_KNEE = vec2f(0.0100, 0.5000);
const GAIT_ANKLE = vec2f(-0.0120, 0.0800);
const GAIT_HEEL = vec2f(-0.0700, 0.0000);
const GAIT_TOE = vec2f(0.1800, 0.0000);
const GAIT_THIGH = 0.4301;
const GAIT_SHIN = 0.4206;
const GAIT_SHOULDER = vec2f(0.0, 1.43);
const GAIT_ELBOW = vec2f(0.0, 1.14);
// each number for one who walks and for one who runs: metres in a pair of steps, the share of it a foot stands
const GAIT_STEP_PAIR = vec2f(1.4000, 1.9500);
const GAIT_STANCE = vec2f(0.6000, 0.3600);
const GAIT_SET_DOWN = vec2f(0.3100, 0.1700);
const GAIT_TOES_UP = vec2f(14.0000, 7.0000);
const GAIT_HEEL_UP = vec2f(52.0000, 54.0000);
const GAIT_FLAT_FROM = vec2f(0.1000, 0.0500);
const GAIT_FLAT_TO = vec2f(0.3400, 0.1500);
const GAIT_HIP_MEAN = vec2f(0.8980, 0.8930);
const GAIT_HIP_RISE = vec2f(0.0125, 0.0300);
const GAIT_HIP_HIGHEST = vec2f(0.3000, 0.4300);
// where a walker's ankle leaves the ground and comes back to it, from the hip, and how it is lifted between
const GAIT_LEAVES = vec2f(-0.4052, -0.6873);
const GAIT_LANDS = vec2f(0.2769, -0.7962);
const GAIT_LIFT = vec2f(0.0000, 0.0500);
// a runner's ankle in the air, from the hip, and the degrees its foot is tipped, by the powers of the share of the air time that is
// over: the heel comes up behind to the knee's height, the knee drives ahead, the foot comes down under the body
// (tools/city/people/run.py makes these from the numbers above and draws the run)
const RUN_AIR = array<vec3f, 6>(vec3f(-0.4001, -0.7098, -54.0), vec3f(-0.9193, -0.4300, -67.4444), vec3f(-0.5522, 9.0128, -832.1951), vec3f(12.2326, -25.3191, 3628.6262), vec3f(-14.4591, 25.3883, -4217.6385), vec3f(4.2460, -8.7678, 1549.6519));
// a runner's shoulders turn against the hips, degrees either way, and the forearms come in before the chest, metres a metre
const RUN_TWIST = 8.0;
const RUN_INWARD = 0.34;
// how far one leans ahead: metres a metre over the hip
const GAIT_LEAN = vec2f(0.0000, 0.0900);
// degrees: the upper arm's swing either way and how far ahead of straight down it hangs, the elbow's bend and how much more of it
// when the arm is ahead
const GAIT_ARM_SWING = vec2f(19.0, 30.0);
const GAIT_ARM_REST = vec2f(2.0, -15.0);
const GAIT_ELBOW_REST = vec2f(9.0, 86.0);
const GAIT_ELBOW_SWING = vec2f(20.0, 12.0);
// the bicycle (out, up), as people_street.py builds it: its axles, the crank's middle and length, the rider's hips, the ball of the
// foot that is on the pedal, degrees the foot is tipped there and on tiptoe on the ground, and where that ankle is
const RIDE_BACK = vec2f(-0.4700, 0.3400);
const RIDE_FRONT = vec2f(0.5800, 0.3400);
const RIDE_CRANK = vec2f(-0.0300, 0.2900);
const RIDE_CRANK_LONG = 0.1700;
const RIDE_HIP = vec2f(-0.2200, 0.9900);
const RIDE_BALL = vec2f(0.1000, 0.0000);
const RIDE_TIP = -12.0;
const RIDE_TIPTOE = -35.0;
const RIDE_GROUND = vec2f(-0.2200, 0.1760);

struct Limb { at: vec2f, look: vec2f }

// a point turned by (cosine, sine) in the plane (out, up)
fn swung(point: vec2f, turn: vec2f) -> vec2f {
	return vec2f(turn.x * point.x - turn.y * point.y, turn.y * point.x + turn.x * point.y);
}

fn turn_of(angle: f32) -> vec2f {
	return vec2f(cos(angle), sin(angle));
}

// a corner of a leg whose hip is here and whose ankle is wanted there, its foot tipped so
fn leg_corner(rest: vec2f, look: vec2f, upper: bool, hip: vec2f, wanted: vec2f, tip: vec2f) -> Limb {
	// a leg too short for where its foot should be stays straight, the foot a little short of it
	let far = min(length(wanted - hip), GAIT_THIGH + GAIT_SHIN - 0.0005);
	let ahead = normalize(wanted - hip);
	let ankle = hip + ahead * far;
	let along = (GAIT_THIGH * GAIT_THIGH - GAIT_SHIN * GAIT_SHIN + far * far) / (2.0 * far);
	let knee = hip + ahead * along + vec2f(-ahead.y, ahead.x) * sqrt(max(GAIT_THIGH * GAIT_THIGH - along * along, 0.0));
	var answer: Limb;
	if (upper) {
		let bone = GAIT_KNEE - GAIT_HIP;
		let to = knee - hip;
		let thigh = vec2f(dot(bone, to), bone.x * to.y - bone.y * to.x) / (GAIT_THIGH * GAIT_THIGH);
		answer.at = hip + swung(rest - GAIT_HIP, thigh);
		answer.look = swung(look, thigh);
	} else {
		let bone = GAIT_ANKLE - GAIT_KNEE;
		let to = ankle - knee;
		let shin = vec2f(dot(bone, to), bone.x * to.y - bone.y * to.x) / (GAIT_SHIN * GAIT_SHIN);
		// the foot turns round the ankle by itself: what lies under the ankle is foot, a hand's breadth over it shin
		let foot = 1.0 - smoothstep(0.075, 0.16, rest.y);
		answer.at = mix(knee + swung(rest - GAIT_KNEE, shin), ankle + swung(rest - GAIT_ANKLE, tip), foot);
		answer.look = mix(swung(look, shin), swung(look, tip), foot);
	}
	return answer;
}

// a corner of one who walks (pace 0) or runs (1)
fn walker_corner(rest: vec2f, look: vec2f, limb: u32, pace: u32, phase: f32, wide: f32) -> Limb {
	// the right leg and arm are half a pair of steps behind the left ones
	let own_phase = fract(phase + select(0.0, 0.5, limb == 3u || limb == 4u || limb == 7u || limb == 8u));
	let hip = vec2f(0.0, GAIT_HIP_MEAN[pace] + GAIT_HIP_RISE[pace] * cos(12.5663706 * (phase - GAIT_HIP_HIGHEST[pace])));
	let rise = vec2f(0.0, hip.y - GAIT_HIP.y);
	let stance = GAIT_STANCE[pace];
	var answer: Limb;
	answer.at = rest + rise + vec2f(max(rest.y - GAIT_HIP.y, 0.0) * GAIT_LEAN[pace], 0.0);
	answer.look = look;
	if (limb >= 1u && limb <= 4u) {
		let standing = own_phase < stance;
		let share = clamp((own_phase - stance) / (1.0 - stance), 0.0, 1.0);
		let late = max(own_phase - GAIT_FLAT_TO[pace], 0.0) / (stance - GAIT_FLAT_TO[pace]);
		let heel_up = GAIT_HEEL_UP[pace];
		let toes_up = GAIT_TOES_UP[pace];
		let run = RUN_AIR[0] + share * (RUN_AIR[1] + share * (RUN_AIR[2] + share * (RUN_AIR[3] + share * (RUN_AIR[4] + share * RUN_AIR[5]))));
		let tipped_in_air = select(-heel_up + (heel_up + toes_up) * smoothstep(0.15, 0.9, share), run.z, pace == 1u);
		let tipped = radians(select(tipped_in_air, toes_up * (1.0 - smoothstep(0.0, GAIT_FLAT_FROM[pace], own_phase)) - heel_up * late * late, standing));
		let tip = turn_of(tipped);
		let held = select(GAIT_TOE, GAIT_HEEL, tipped > 0.0);
		let on_ground = vec2f(GAIT_SET_DOWN[pace] - GAIT_STEP_PAIR[pace] * own_phase + held.x, 0.0) + swung(GAIT_ANKLE - held, tip);
		let walked = mix(GAIT_LEAVES, GAIT_LANDS, smoothstep(0.0, 1.0, share)) + GAIT_LIFT * sin(3.14159265 * share);
		let in_air = hip + select(walked, run.xy, pace == 1u);
		answer = leg_corner(rest, look, limb == 1u || limb == 3u, hip, select(in_air, on_ground, standing), tip);
	} else if (limb >= 5u && limb <= 8u) {
		// an arm swings against the leg of its side, and its elbow bends as it comes ahead
		let swing = radians(GAIT_ARM_REST[pace] - GAIT_ARM_SWING[pace] * wide * cos(6.2831853 * own_phase));
		let bend = swing + radians(GAIT_ELBOW_REST[pace] + GAIT_ELBOW_SWING[pace] * wide * (0.5 - 0.5 * cos(6.2831853 * own_phase)));
		let shoulder = GAIT_SHOULDER + rise + vec2f(0.5 * GAIT_LEAN[pace], 0.0);
		if (limb == 5u || limb == 7u) {
			answer.at = shoulder + swung(rest - GAIT_SHOULDER, turn_of(swing));
			answer.look = swung(look, turn_of(swing));
		} else {
			answer.at = shoulder + swung(GAIT_ELBOW - GAIT_SHOULDER, turn_of(swing)) + swung(rest - GAIT_ELBOW, turn_of(bend));
			answer.look = swung(look, turn_of(bend));
		}
	}
	return answer;
}

// how far a runner's corner is turned with the shoulders: the arms whole, the body from the belt up, the head looks ahead
fn twisted(high: f32, limb: u32, phase: f32) -> vec2f {
	let body = clamp((high - 0.95) / 0.4, 0.0, 1.0) * clamp((1.62 - high) / 0.12, 0.0, 1.0);
	let share = select(select(0.0, body, limb == 0u), 1.0, limb >= 5u && limb <= 8u);
	return turn_of(radians(RUN_TWIST * cos(6.2831853 * phase)) * share);
}

// a corner of a bicycle or its rider: in one phase the wheels turn five times and the crank twice; rides: 0 stands, a foot on the ground
fn rider_corner(rest: vec2f, look: vec2f, limb: u32, phase: f32, rides: f32) -> Limb {
	let wheel = turn_of(-31.4159265 * phase);
	let crank = turn_of(-12.5663706 * phase);
	let side = select(-RIDE_CRANK_LONG, RIDE_CRANK_LONG, limb == 1u || limb == 2u || limb == 12u);
	var answer: Limb;
	answer.at = rest;
	answer.look = look;
	if (limb >= 1u && limb <= 4u) {
		let pressed = turn_of(radians(RIDE_TIP));
		let pedal = RIDE_CRANK + vec2f(0.0, 0.012) + crank * side + swung(GAIT_ANKLE - RIDE_BALL, pressed);
		let stands = select(0.0, 1.0 - rides, limb <= 2u);
		answer = leg_corner(rest, look, limb == 1u || limb == 3u, RIDE_HIP, mix(pedal, RIDE_GROUND, stands), turn_of(radians(mix(RIDE_TIP, RIDE_TIPTOE, stands))));
	} else if (limb == 9u || limb == 10u) {
		let axle = select(RIDE_FRONT, RIDE_BACK, limb == 9u);
		answer.at = axle + swung(rest - axle, wheel);
		answer.look = swung(look, wheel);
	} else if (limb == 11u) {
		answer.at = RIDE_CRANK + swung(rest - RIDE_CRANK, crank);
		answer.look = swung(look, crank);
	} else if (limb >= 12u) {
		answer.at = rest - vec2f(side, 0.0) + crank * side;
	}
	return answer;
}

fn stood(corner: u32, thing: u32) -> Stood {
	let turn = bitcast<f32>(placed[thing + 3u]);
	let walk = placed[thing + 4u];
	let phase = f32(walk & 65535u) / 65536.0;
	let walks = f32((walk >> 16u) & 255u) / 255.0;
	let last = f32(walk >> 24u) / 255.0;
	let kind = (part_corners[corner + 9u] >> 12u) & 15u;
	let limb = (part_corners[corner + 9u] >> 8u) & 15u;
	let across = bitcast<f32>(part_corners[corner]) + bitcast<f32>(part_corners[corner + 1u]);
	let rest = vec2f(bitcast<f32>(part_corners[corner + 5u]) + bitcast<f32>(part_corners[corner + 6u]), bitcast<f32>(part_corners[corner + 2u]) + bitcast<f32>(part_corners[corner + 3u]) + bitcast<f32>(part_corners[corner + 4u]));
	let bent = unpack4x8snorm(part_corners[corner + 7u]).xyz;
	// where the corner is and looks along the way across, which only a run changes
	var aside = across;
	var aside_look = bent.x;
	var size = 0.5 + last * 0.7;
	var here: Limb;
	here.at = rest;
	here.look = bent.zy;
	if (kind == 2u) {
		here = rider_corner(rest, bent.zy, limb, phase, walks);
		// the last byte is how far its front points up, as the street does
		let nose = turn_of((last - 0.5) * 0.6);
		here.at = swung(here.at, nose);
		here.look = swung(here.look, nose);
		size = 1.0;
	} else if (limb != 9u) {
		// no two swing their arms alike
		let wide = 0.55 + 0.9 * fract(f32(placed[thing + 5u] >> 8u) * 0.618034);
		here = walker_corner(rest, bent.zy, limb, min(kind, 1u), phase, select(wide, 0.85 + 0.2 * wide, kind == 1u));
		if (kind == 1u) {
			let forearm = select(0.0, select(1.0, -1.0, limb == 6u), limb == 6u || limb == 8u);
			let inward = across + forearm * RUN_INWARD * max(distance(rest, GAIT_ELBOW) - 0.05, 0.0);
			let twist = twisted(rest.y, limb, phase);
			aside = mix(across, inward * twist.x + here.at.x * twist.y, walks);
			aside_look = mix(bent.x, bent.x * twist.x + here.look.x * twist.y, walks);
			here.at.x = here.at.x * twist.x - inward * twist.y;
			here.look.x = here.look.x * twist.x - bent.x * twist.y;
		}
		here.at = mix(rest, here.at, walks);
		here.look = mix(bent.zy, here.look, walks);
	}
	let along_way = way_along(turn);
	let outward = way_out(turn);
	var answer: Stood;
	// the cloth's weave stays on the limb: where the corner is when the model stands
	answer.own = (along_way * across + vec3f(0.0, rest.y, 0.0) + outward * rest.x) * size;
	answer.place = vec3f(bitcast<f32>(placed[thing]), bitcast<f32>(placed[thing + 1u]), bitcast<f32>(placed[thing + 2u])) + (along_way * aside + vec3f(0.0, here.at.y, 0.0) + outward * here.at.x) * size;
	answer.normal = along_way * aside_look + vec3f(0.0, here.look.y, 0.0) + outward * here.look.x;
	return answer;
}
`

export const WALKERS_SHADER = exchanged(mover_parts(), MOVER_PLACING, WALKER_PLACING)

export const WALKERS_CASTER = exchanged(PARTS_CASTER, STOOD, WALKER_PLACING)

// the shade under one who walks, which holds him on the ground when no sun does: as UNDER, but small and with a soft middle
export const UNDER_WALKERS_SHADER = exchanged(exchanged(UNDER_SHADER, "vec2f(select(around.x - 0.35, around.x + 0.12, column == 0u || column == 3u), select(around.y - 0.35, around.y + 0.12, row == 0u || row == 3u))", "vec2f(select(around.x * 0.3, around.x, column == 0u || column == 3u), select(around.y * 0.3, around.y, row == 0u || row == 3u))"), "corner.dark * 0.72", "corner.dark * 0.5")

// a lamp, twelve numbers: its place, its radius, the way it looks, how strong it is (0 a dark lens), its colour, and 1 where only its
// glow is wanted. Drawn twice: the lens itself, a disc, and the glow round a lit one, which turns to the eye and is laid over
export const LAMPS_SHADER = LIGHT + `
@group(0) @binding(7) var<storage, read> lamps: array<vec4f>;

struct Corner {
	@builtin(position) position: vec4f,
	@location(0) place: vec3f,
	@location(1) at: vec2f,
	@location(2) @interpolate(flat) light: vec3f,
	@location(3) @interpolate(flat) strength: f32,
}

fn corner_at(index: u32) -> vec2f {
	return vec2f(select(-1.0, 1.0, index == 1u || index == 2u || index == 4u), select(-1.0, 1.0, index == 2u || index == 4u || index == 5u));
}

@vertex fn lens_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let where_it_is = lamps[instance * 3u];
	let way = lamps[instance * 3u + 1u];
	let paint = lamps[instance * 3u + 2u];
	let at = corner_at(index);
	let aside = normalize(cross(vec3f(0.0, 1.0, 0.0), way.xyz));
	var corner: Corner;
	corner.place = where_it_is.xyz + (aside * at.x + cross(way.xyz, aside) * at.y) * where_it_is.w;
	corner.position = select(frame.view * vec4f(corner.place - frame.eye.xyz, 1.0), vec4f(0.0, 0.0, 2.0, 1.0), paint.w > 0.5);
	corner.at = at;
	corner.light = paint.rgb;
	corner.strength = way.w;
	return corner;
}

@fragment fn lens_fragment(corner: Corner) -> @location(0) vec4f {
	let far = dot(corner.at, corner.at);
	if (far > 1.0) {
		discard;
	}
	// the lit lens is brightest in its middle, the dark one shows a little of the sky
	let light = corner.light * select(frame.sky_light.rgb * 0.8, vec3f(corner.strength * (1.15 - 0.45 * far)), corner.strength > 0.0);
	return to_screen(through_air(light, corner.place), corner.position.xy);
}

@vertex fn glow_vertex(@builtin(vertex_index) index: u32, @builtin(instance_index) instance: u32) -> Corner {
	let where_it_is = lamps[instance * 3u];
	let way = lamps[instance * 3u + 1u];
	let to_eye = frame.eye.xyz - where_it_is.xyz;
	let far = length(to_eye);
	let towards = to_eye / max(far, 0.01);
	let faces = max(dot(towards, way.xyz), 0.0);
	let at = corner_at(index);
	let aside = normalize(cross(vec3f(0.0, 1.0, 0.0), towards));
	// far away it stays a point of light one can see
	let wide = where_it_is.w * 2.0 + far * 0.0022;
	var corner: Corner;
	corner.place = where_it_is.xyz + towards * min(0.25, far * 0.2) + (aside * at.x + cross(towards, aside) * at.y) * wide;
	corner.position = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.view * vec4f(corner.place - frame.eye.xyz, 1.0), way.w > 0.0 && faces > 0.05);
	corner.at = at;
	corner.light = lamps[instance * 3u + 2u].rgb;
	corner.strength = smoothstep(0.05, 0.6, faces);
	return corner;
}

@fragment fn glow_fragment(corner: Corner) -> @location(0) vec4f {
	let left = max(0.0, 1.0 - length(corner.at));
	let share = left * left * left * corner.strength * 0.45;
	// added to what is there: no alpha of its own
	return vec4f(corner.light * share, 0.0);
}
`
