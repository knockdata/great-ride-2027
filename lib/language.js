// lib/language.js — the page in the reader's language: English, or simplified Chinese where the browser says Chinese.
//
//   language                   "english" or "simplified_chinese"
//   translate(text, values)    the text in it, {name} in it replaced by values.name; a text without a translation stays English
import simplified_chinese from "lib/simplified_chinese.json"

export const language = /^zh\b/i.test(navigator.language ?? "") ? "simplified_chinese" : "english"
const texts = language === "simplified_chinese" ? simplified_chinese : {}

export function translate(text, values = {}) {
	return Object.entries(values).reduce((told, [name, value]) => told.replaceAll(`{${name}}`, String(value)), texts[text] ?? text)
}
