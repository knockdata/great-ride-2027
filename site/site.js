// site/site.js: where the page plays (index.html), the game in place of the landing page. Else the download for the
// visitor's own system stands first.

function put_first() {
	if (navigator.userAgent.includes("Windows")) {
		document.querySelector("[data-system=mac]").before(document.querySelector("[data-system=windows]"))
	} else {
		// the Mac's download stands first already
	}
}

async function play() {
	const { game, styles } = document.currentScript.dataset
	document.body.replaceChildren()
	document.getElementById("site_style").remove()
	document.documentElement.style.background = "#101214"
	document.title = "Great Ride 2027"
	document.querySelector("[name=viewport]").content += ", maximum-scale=1"
	for (const style of styles.split(" ")) {
		const $style = document.createElement("link")
		$style.rel = "stylesheet"
		$style.href = style
		document.head.append($style)
	}
	try {
		await import(new URL(game, document.baseURI).href)
	} catch (error) {
		await fetch_page_again(error)
	}
}

// a page the browser kept from before names code the site no longer has: the page is fetched anew, once
async function fetch_page_again(error) {
	console.log(`site: the game did not come: ${error.message}`)
	if (sessionStorage.getItem("fetched_again") === null) {
		sessionStorage.setItem("fetched_again", "yes")
		await fetch(location.href, { cache: "reload" })
		location.reload()
	} else {
		sessionStorage.removeItem("fetched_again")
		// over all of the page, as the game's own words (game/drive/page.css)
		document.body.dataset.notice = "The game could not be loaded. Close this page and open it again."
	}
}

if (plays) {
	play()
} else {
	put_first()
}
