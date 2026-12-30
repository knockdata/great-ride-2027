// game/drive/install_guide.jsx — in a phone's browser, in place of the game, which needs the whole screen: how the game is added to this phone's home screen, from where it has
// that, as a recording of it with its steps in words.
//
//   show_install_guide()        the page is the guide from now on: nothing of the game is asked for
import "game/drive/app.css"
import "game/drive/install_guide.css"
import { Show, computed } from "lib/ui/ui.js"
import { mount } from "lib/ui/app.js"
import { install, install_way, keep_files } from "game/drive/page.js"
import { translate } from "lib/language.js"

const STEPS = {
	ios_safari: ["Tap the menu button at the bottom left of Safari, then Share.", "Tap Add to Home Screen (under View More when it is not listed).", "Keep Open as Web App on and tap Add."],
	ios_browser: ["Tap Share in the address bar.", "Tap Add to Home Screen.", "Tap Add."],
	android_chrome: ["Tap ⋮ at the top right.", "Tap Add to home screen or Install app.", "Tap Install."],
	android_samsung: ["Tap ≡ at the foot.", "Tap Add page to.", "Tap Home screen, then Add."],
}
// each way's recording, in public/install; the other ways have their steps in words alone
const RECORDINGS = { ios_safari: "ios.gif" }

function Steps({ way }) {
	return (
		<div class="install_how">
			<Show when={RECORDINGS[way] !== undefined}>
				{() => <img class="install_recording" name="install_recording" src={new URL(`install/${RECORDINGS[way]}`, document.baseURI).href} alt="" />}
			</Show>
			<ol class="install_steps">
				{STEPS[way].map((step) => <li>{translate(step)}</li>)}
			</ol>
		</div>
	)
}

function InstallGuide({ way }) {
	return (
		<div class="install_guide" name="install_guide">
			<div class="install_title">{translate("Add Great Ride to Your Home Screen")}</div>
			<div class="install_why">{translate("It then opens as an app, on the whole screen.")}</div>
			{() => way.value === "prompt" || way.value === "" ? undefined : <Steps way={way.value} />}
			<Show when={computed(() => way.value === "prompt")}>
				{() => <button class="install_button" name="install" onclick={install}>{translate("Install")}</button>}
			</Show>
		</div>
	)
}

export function show_install_guide() {
	mount(() => <div class="screen"><div class="page"><InstallGuide way={install_way} /></div></div>)
	keep_files()
}
