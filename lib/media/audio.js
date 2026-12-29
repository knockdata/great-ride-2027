// lib/media/audio.web.js — lib/media/audio.h on Web Audio. load_sound() answers at once
// natively; here a 16-bit PCM WAV is read at once too (the music's recorded instruments, made
// sounds: 1110-10, a piano note decoded in the background came 13 to 27 ms after the drum
// meant for the same moment), anything else decodes in the background (decodeAudioData): its
// duration() is 0 until then, and a play() asked for meanwhile starts once it
// has. play's at is a time on the context's own clock (time()), where every sound given the
// same at starts on the same sample. A page may make sound only after the user has pressed something, so
// the audio context, made when a sound is first wanted, is resumed on the next key, pointer or touch
// press: what plays before it waits until then. A press makes none (1125-11: the first key typed in an
// editor made one, 77 ms, and its audio thread ran on in a page that never sounds).
const VOICES = 32
let context
let master
let next_id = 1
const playing = []

function audio_context() {
	if (context === undefined) {
		// WebKit (the phone's web view, Safari) plays a page's Web Audio as "ambient", which the
		// silent switch mutes, whatever the app's own audio session says (platform/ios/window.m):
		// "playback" sounds with it on, as a music app does (1112-8)
		if (navigator.audioSession !== undefined) {
			navigator.audioSession.type = "playback"
		}
		context = new AudioContext()
		master = context.createGain()
		master.connect(context.destination)
	}
	return context
}

function resume() {
	if (context !== undefined && context.state === "suspended") {
		context.resume()
	}
}

globalThis.addEventListener("pointerdown", resume, true)
globalThis.addEventListener("keydown", resume, true)
globalThis.addEventListener("touchend", resume, true)

// bytes: the file's (wav, mp3, aac, ogg as the browser decodes them)
export function load_sound(bytes) {
	const sound = { buffer: wav_buffer(bytes), waiting: [] }
	if (sound.buffer === undefined) {
		const copy = bytes.slice().buffer
		audio_context().decodeAudioData(copy).then((buffer) => decoded(sound, buffer), (error) => console.error(`load_sound: ${error.message}`))
	} else {
		// read already
	}
	return sound
}

// a 16-bit PCM WAV file's samples as an AudioBuffer at its own rate (Web Audio resamples it as it
// plays), else undefined (another format, or another WAV: decodeAudioData's)
function wav_buffer(bytes) {
	let result
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
	function text(at) {
		return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
	}
	if (bytes.length >= 44 && text(0) === "RIFF" && text(8) === "WAVE") {
		let format
		let at = 12
		while (at + 8 <= bytes.length && result === undefined) {
			const name = text(at)
			const size = view.getUint32(at + 4, true)
			if (name === "fmt ") {
				format = { code: view.getUint16(at + 8, true), channels: view.getUint16(at + 10, true), rate: view.getUint32(at + 12, true), bits: view.getUint16(at + 22, true) }
			} else if (name === "data" && format !== undefined && format.code === 1 && format.bits === 16 && format.channels > 0) {
				const frames = Math.floor(Math.min(size, bytes.length - at - 8) / 2 / format.channels)
				if (frames > 0) {
					result = audio_context().createBuffer(format.channels, frames, format.rate)
					for (let channel = 0; channel < format.channels; channel += 1) {
						const samples = result.getChannelData(channel)
						for (let frame = 0; frame < frames; frame += 1) {
							samples[frame] = view.getInt16(at + 8 + (frame * format.channels + channel) * 2, true) / 32768
						}
					}
				} else {
					// no samples: decodeAudioData says so
				}
			} else {
				// another chunk
			}
			at += 8 + size + (size % 2)
		}
	} else {
		// not a WAV
	}
	return result
}

// the audio clock now, in seconds (lib/media/audio.h time): the context's, standing still while it
// waits for the page's first press
export function time() {
	return audio_context().currentTime
}

function decoded(sound, buffer) {
	sound.buffer = buffer
	for (const start of sound.waiting) {
		start()
	}
	sound.waiting = []
}

export function duration(sound) {
	return sound.buffer === undefined ? 0 : sound.buffer.duration
}

// the sound's shape as count bars, 0..255, the loudest 255; all 0 until it is decoded
export function peaks(sound, count) {
	const heights = new Uint8Array(count)
	if (sound.buffer !== undefined) {
		const samples = sound.buffer.getChannelData(0)
		const loudest_of = []
		let loudest = 0
		for (let bar = 0; bar < count; bar += 1) {
			const start = Math.floor((samples.length * bar) / count)
			const end = Math.floor((samples.length * (bar + 1)) / count)
			let peak = 0
			for (let index = start; index < end; index += 1) {
				peak = Math.max(peak, Math.abs(samples[index]))
			}
			loudest_of.push(peak)
			loudest = Math.max(loudest, peak)
		}
		for (let bar = 0; bar < count && loudest > 0; bar += 1) {
			heights[bar] = Math.floor((loudest_of[bar] / loudest) * 255)
		}
	} else {
		// not decoded yet
	}
	return heights
}

// options: { volume, pan, loop, playback_rate, offset (seconds), at (time()'s seconds), length and
// release (seconds: held, then faded out as a damper falls, (1 - t / release)^2) }; the oldest
// of 32 voices stops for a new one
export function play(sound, options) {
	const id = next_id
	next_id += 1
	const voice = { id, source: undefined, gain: undefined, panner: undefined, stopped: false, options: { ...options } }
	if (playing.length >= VOICES) {
		stop_voice(playing[0])
	}
	playing.push(voice)
	function start() {
		if (voice.stopped === false) {
			const audio = audio_context()
			const source = audio.createBufferSource()
			source.buffer = sound.buffer
			source.loop = Boolean(voice.options.loop)
			source.playbackRate.value = voice.options.playback_rate ?? 1
			const gain = audio.createGain()
			const volume = voice.options.volume ?? 1
			const at = Math.max(voice.options.at ?? 0, audio.currentTime)
			gain.gain.value = volume
			const panner = audio.createStereoPanner()
			panner.pan.value = voice.options.pan ?? 0
			source.connect(gain).connect(panner).connect(master)
			source.addEventListener("ended", () => forget(voice))
			source.start(at, voice.options.offset ?? 0)
			if (voice.options.length !== undefined) {
				const release = Math.max(0.001, voice.options.release ?? 0.3)
				const held = at + voice.options.length
				gain.gain.setValueAtTime(volume, held)
				gain.gain.setValueCurveAtTime(release_curve(volume), held, release)
				source.stop(held + release)
			} else {
				// as long as the sound is
			}
			voice.source = source
			voice.gain = gain
			voice.panner = panner
		}
	}
	if (sound.buffer !== undefined) {
		start()
	} else {
		sound.waiting.push(start)
	}
	return id
}

// a release's volumes from volume down to nothing, (1 - t)^2
function release_curve(volume) {
	const points = new Float32Array(16)
	for (let index = 0; index < points.length; index += 1) {
		const left = 1 - index / (points.length - 1)
		points[index] = volume * left * left
	}
	return points
}

function forget(voice) {
	const index = playing.indexOf(voice)
	if (index >= 0) {
		playing.splice(index, 1)
	}
}

function stop_voice(voice) {
	voice.stopped = true
	voice.source?.stop()
	forget(voice)
}

// a playing sound's { volume, pan, playback_rate }: those given; one still
// waiting for its sound to decode starts with them
export function adjust(id, options) {
	for (const voice of playing) {
		if (voice.id === id) {
			voice.options = { ...voice.options, ...options }
			if (voice.source !== undefined) {
				voice.gain.gain.value = voice.options.volume ?? 1
				voice.panner.pan.value = voice.options.pan ?? 0
				voice.source.playbackRate.value = voice.options.playback_rate ?? 1
			}
		}
	}
}

// one sound by its id, or every sound when id is undefined
export function stop(id) {
	for (const voice of [...playing]) {
		if (id === undefined || voice.id === id) {
			stop_voice(voice)
		}
	}
}

export function set_volume(volume) {
	audio_context()
	master.gain.value = volume
}
