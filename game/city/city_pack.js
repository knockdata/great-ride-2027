// game/city/city_pack.js — what a pack's record says of its faces and its pictured things.
//
//   pictured_of(record, detail)  the pictured things of a pack, each with the layers a detail draws: [{ name, low, high, cards, pictures: [{ side, at }],
//                                layers: [{ seen, corners, triangles, spots, step, origin }] }], every place counted from the stream's beginning
//   levels_of(square)            { base, coarse, leveled }: how many of its triangles' corners are level 1, and levels 1 and 2 together;
//                                whether the record says so itself
//
// "pictured": what is a few large faces with a picture, its detail in layers laid on it. Its bytes lie at "pictured_at", their places
// counted from there: a layer's corners and triangles as a square's, spots (where on the picture each corner lies, two numbers of 16 bits)
// and the pictures (four bytes a dot) as they go to the GPU. seen: 5000, 500 or 75 metres; the second picture is that for the nearest.
// cards: trees from afar.
//
// A square's triangles come in three levels, each adding to the ones before: 1 the large faces, right from afar and closed by
// themselves; 2 what is worth seeing at middle distance; 3 what is worth seeing close by. The record says "triangles": [where, how many,
// levels 1 and 2] and "levels": { base: how many are level 1, corners: how many corners levels 1 and 2 use, whole }. Its corners lie in the
// same order, so level 3 can be left out from the end. whole: { corners, triangles } are walls without their windows' holes: from afar
// they stand in the place of the cut ones, which are level 2. Of a square without "levels" all that is not fine is level 1.

export function levels_of({ triangles, levels }) {
	const coarse = (triangles[2] ?? triangles[1]) * 3
	return { base: levels === undefined ? coarse : levels.base * 3, coarse, leveled: levels !== undefined }
}

export function pictured_of(record, detail) {
	const from = record.pictured_at?.[0] ?? 0
	const near = detail.close > 0
	const moved = ([at, ...rest]) => [at + from, ...rest]
	return (record.pictured ?? []).map(({ pictures, layers, step, origin, ...told }) => ({
		...told,
		pictures: pictures.slice(0, near ? pictures.length : 1).map(({ side, at }) => ({ side, at: moved(at) })),
		layers: layers.filter(({ seen }) => near || seen > 75).map((layer) => ({ seen: layer.seen, corners: moved(layer.corners), triangles: moved(layer.triangles), spots: moved(layer.spots), step, origin })),
	}))
}
