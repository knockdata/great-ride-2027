// game/road/space.js — the small sums the car's pictures share (1223-6): what a matrix does to a place and to a way, and what lies
// between two values.
//
//   turned(matrix, way)          a way as a matrix turns it
//   moved(matrix, place)         a place as it turns and moves it
//   turned_back(matrix, way)     a way of the world in the matrix's own space (it only turns and moves)
//   mixed(from, to, share)       between two values
//   turned_by(from, to)          the short way round from one heading to another, degrees

export function turned(matrix, way) {
	return [0, 1, 2].map((axis) => matrix[axis] * way[0] + matrix[4 + axis] * way[1] + matrix[8 + axis] * way[2])
}

export function moved(matrix, place) {
	return turned(matrix, place).map((value, axis) => value + matrix[12 + axis])
}

export function turned_back(matrix, way) {
	return [0, 1, 2].map((axis) => matrix[axis * 4] * way[0] + matrix[axis * 4 + 1] * way[1] + matrix[axis * 4 + 2] * way[2])
}

export function mixed(from, to, share) {
	return from + (to - from) * share
}

export function turned_by(from, to) {
	return ((((to - from) % 360) + 540) % 360) - 180
}
