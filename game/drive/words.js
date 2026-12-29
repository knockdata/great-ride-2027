// game/drive/words.js — words a canvas writes over the road.
//
//   width_of(words)                                        about their width in their letters' height, as a canvas measures none. A Chinese
//                                                          character is as wide as it is high
//   glass_words(canvas, words, x, y, style, color, shown)  words on the windscreen itself: a soft dark copy under them keeps them
//                                                          readable before a bright sky. style: { size, weight, align }; color: "r, g, b";
//                                                          shown: 0 to 1
const LETTER = 0.57

export function width_of(words) {
	return Array.from(words).reduce((sum, letter) => sum + (/[\u2e80-\u9fff\uff00-\uffef]/.test(letter) ? 1 : LETTER), 0)
}

export function glass_words(canvas, words, x, y, style, color, shown) {
	const away = Math.max(0.7, style.size * 0.05)
	canvas.text(words, x + away * 0.8, y + away, { ...style, color: `rgba(0, 0, 0, ${(0.55 * shown).toFixed(2)})`, baseline: "middle" })
	canvas.text(words, x, y, { ...style, color: `rgba(${color}, ${shown.toFixed(2)})`, baseline: "middle" })
}
