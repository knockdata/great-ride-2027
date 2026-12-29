// lib/media/speech.js — words spoken by the browser's voices. A language is named by its tag ("sv-SE").
//
//   can_speak(tag)             whether a voice speaks that language
//   await speak(text, tag)     in the best voice of it; throws when there is none
//   stop()
const SPEECH = globalThis.speechSynthesis
let voices = []
// what is being said, and what waits for its end
let saying = { words: undefined, done: undefined }

// a browser may have its list only a moment after it was first asked
function read_voices() {
	voices = SPEECH.getVoices()
}

if (SPEECH !== undefined) {
	read_voices()
	SPEECH.addEventListener?.("voiceschanged", read_voices)
} else {
	// a browser without a voice
}

// a voice's name may say how good it is ("Daniel (Enhanced)", "Ava (Premium)")
function quality_of({ name }) {
	return /premium/i.test(name) ? 3 : /enhanced|natural/i.test(name) ? 2 : 1
}

function tag_of({ lang }) {
	return lang.toLowerCase().replace("_", "-")
}

// the best one of the language: its quality, then the tag's own country, then one on this device
function voice_for(tag) {
	const wanted = tag.toLowerCase()
	const worth = (voice) => quality_of(voice) * 4 + (tag_of(voice) === wanted ? 2 : 0) + (voice.localService ? 1 : 0)
	return voices.filter((voice) => tag_of(voice).split("-")[0] === wanted.split("-")[0]).sort((one, other) => worth(other) - worth(one))[0]
}

export function can_speak(tag) {
	return voice_for(tag) !== undefined
}

function settle() {
	const { done } = saying
	saying = { words: undefined, done: undefined }
	done?.()
}

export function stop() {
	settle()
	SPEECH?.cancel()
}

export function speak(text, tag) {
	const voice = voice_for(tag)
	if (voice !== undefined) {
		stop()
		const words = new SpeechSynthesisUtterance(text)
		words.voice = voice
		words.lang = voice.lang
		return new Promise((resolve) => {
			function ended() {
				if (saying.words === words) {
					settle()
				} else {
					// something newer is being said
				}
			}
			saying = { words, done: resolve }
			words.addEventListener("end", ended)
			words.addEventListener("error", ended)
			SPEECH.speak(words)
		})
	} else {
		throw new Error(`no voice speaks "${tag}"`)
	}
}
