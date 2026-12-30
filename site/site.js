// site/site.js: where the page plays (index.html), the game in place of the landing page. Else the button for the visitor's own device
// stands first, and the downloads say which release they are; without a release they are not shown.
const REPOSITORY = document.querySelector("footer a").href.replace("https://github.com/", "")
const on_phone = navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches
const $release = document.getElementById("release")

function put_first() {
	if (on_phone) {
		document.body.classList.add("on_phone")
		document.getElementById("play").textContent = "Play on This Phone"
	} else if (navigator.userAgent.includes("Windows")) {
		document.querySelector("[data-system=mac]").before(document.querySelector("[data-system=windows]"))
	} else {
		// the Mac's download stands first already
	}
}

async function show_release() {
	const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases/latest`)
	if (response.ok) {
		const { tag_name, assets } = await response.json()
		const megabytes = Math.round(Math.max(...assets.map((asset) => asset.size)) / 1e6)
		$release.querySelector("a").textContent = `Release ${tag_name.slice(1)}`
		$release.firstChild.textContent = ""
		$release.childNodes[2].textContent = `, about ${megabytes} MB. Also for `
	} else if (response.status === 404) {
		document.body.classList.add("unreleased")
		$release.textContent = "The Mac and Windows apps come with the first release."
	} else {
		// GitHub does not say now: the links lead to the latest release all the same
	}
}

async function play() {
	const { game, style } = document.currentScript.dataset
	document.body.replaceChildren()
	document.getElementById("site_style").remove()
	document.documentElement.style.background = "#101214"
	document.title = "Great Ride 2027"
	document.querySelector("[name=viewport]").content += ", maximum-scale=1"
	const $style = document.createElement("link")
	$style.rel = "stylesheet"
	$style.href = style
	document.head.append($style)
	await import(new URL(game, document.baseURI).href)
}

if (plays) {
	play()
} else {
	put_first()
	show_release()
}
