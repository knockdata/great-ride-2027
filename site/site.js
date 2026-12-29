// site/site.js: the button for the visitor's own device stands first, and the downloads say which release they are; without a release
// they are not shown.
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

put_first()
show_release()
