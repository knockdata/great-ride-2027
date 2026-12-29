// game/drive/install_guide.jsx — in a phone's browser, before the map: how the game is added to this phone's home screen, from where it has
// the whole screen, as a recording of it with its steps in words; and a way to play at once.
//
//   <InstallGuide way={install_way} play={play} />    way: page.js; play(): on to the map
import "game/drive/install_guide.css"
import { Show, computed } from "lib/ui/ui.js"
import { install } from "game/drive/page.js"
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

export function InstallGuide({ way, play }) {
	return (
		<div class="install_guide" name="install_guide">
			<div class="install_title">{translate("Add Great Ride to Your Home Screen")}</div>
			<div class="install_why">{translate("It then opens as an app, on the whole screen.")}</div>
			{() => way.value === "prompt" || way.value === "" ? undefined : <Steps way={way.value} />}
			<div class="install_buttons">
				<Show when={computed(() => way.value === "prompt")}>
					{() => <button class="install_button install_button_main" name="install" onclick={install}>{translate("Install")}</button>}
				</Show>
				<button class="install_button" name="play_here" onclick={play}>{translate("Play in the Browser")}</button>
			</div>
		</div>
	)
}
