// game/drive/guide_voice.js — the directions (guide.js) spoken: the sentence in the app's own language, the street's name in it by a
// voice of the country, so that a Swedish street sounds as it does in Sweden.
//
//   say_guide(sentences, country)    says them ([{ say, street, then }] of guide_step); what was being said before breaks off.
//                                    country: the city's
//   hush()                           nothing more is said
//   is_saying()                      whether its words are in the air: the microphone is deaf meanwhile (1227-8)
//
import { translate, language } from "lib/language.js"
import { speak, stop, can_speak } from "lib/media/speech.js"

const VOICES = { english: "en-GB", simplified_chinese: "zh-CN" }
const COUNTRY_VOICES = { Sweden: "sv-SE", China: "zh-CN" }

// counts what was said: a sentence that broke off says nothing more of itself
let said = 0

// a sentence's pieces, each with the voice that says it: [[words, voice]]
function pieces_of({ say, street, then }, country) {
	const own = VOICES[language] ?? VOICES.english
	const local = COUNTRY_VOICES[country] ?? own
	const [before, after] = translate(say).split("{street}")
	return [[then ? `${translate("Then")}, ${before}` : before, own], [street, can_speak(local) ? local : own], [after ?? "", own]].filter(([words]) => /[^\s:,.，。：]/.test(words))
}

export async function say_guide(sentences, country) {
	said += 1
	const mine = said
	stop()
	for (const [words, voice] of sentences.flatMap((sentence) => pieces_of(sentence, country))) {
		if (mine === said) {
			try {
				await speak(words, voice)
			} catch (error) {
				console.log(`drive: not said: ${error.message}`)
			}
		} else {
			// something newer is being said
		}
	}
}

export function hush() {
	said += 1
	stop()
}
