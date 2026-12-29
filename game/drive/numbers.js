// game/drive/numbers.js — all numbers the driving game is played with, { name: value }: those of its hands (game/controls/numbers.json),
// of the car (game/car/numbers.json) and its own (game/drive/numbers.json: the view, the trees, how many others drive and walk).
import car from "game/car/numbers.json"
import controls from "game/controls/numbers.json"
import game from "game/drive/numbers.json"

export const numbers = Object.fromEntries([...controls.numbers, ...car.numbers, ...game.numbers].map((row) => [row.name, row.value]))
