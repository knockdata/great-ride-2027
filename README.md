# Great Ride 2027

A car driven round Stockholm, in the browser: one round trip of 10.9 km on a sunny day, seven places to start from. On a phone, held sideways, the phone is the wheel; on a computer the keyboard drives.

[![Half a minute of the ride](site/pictures/watch.jpg)](https://knockdata.com/great-ride-2027/new-year.mp4)

**[Play it](https://knockdata.com/great-ride-2027/)** in a computer's browser or from a phone's home screen, or get the app:

| The [latest release](https://github.com/knockdata/great-ride-2027/releases/latest) | [![Latest release](https://img.shields.io/github/v/release/knockdata/great-ride-2027?label=release)](https://github.com/knockdata/great-ride-2027/releases/latest) |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mac, macOS 26                                                                      | [GreatRide-mac.dmg](https://github.com/knockdata/great-ride-2027/releases/latest/download/GreatRide-mac.dmg)                                                       |
| Windows 10 or 11                                                                   | [GreatRide-windows-x64.msix](https://github.com/knockdata/great-ride-2027/releases/latest/download/GreatRide-windows-x64.msix)                                     |
| Windows on ARM                                                                     | [GreatRide-windows-arm64.msix](https://github.com/knockdata/great-ride-2027/releases/latest/download/GreatRide-windows-arm64.msix)                                 |

The browser needs WebGPU: Safari on iOS 26 or macOS 26, or a current Chrome or Edge.

## Work on it

Node 24 or newer.

```sh
npm install
npm run dev        # the page, made again on each change
npm run build      # the page as files: build/page
npm run site       # after it, the landing page and the game at one address: build/site
npm run apps       # after it, a window with the page inside: build/Great Ride 2027.app, build/windows-x64, build/windows-arm64 (needs zig)
npm run pack       # after it, the .dmg and the .msix: dist
```

| Folder          | What is in it                                                          |
| --------------- | ---------------------------------------------------------------------- |
| `game/`         | the game: the road, the car, the traffic, the city, the map, the panel |
| `lib/`          | what it stands on: the elements on the page, WebGPU, sound, languages  |
| `public/assets` | the finished city, streets, car and sounds, cut into pieces            |
| `site/`         | the landing page and the film of the ride                              |
| `native/`       | the window of the Mac and the Windows app                              |

The page opens with 2 MB: the map. A tap on a start fetches what is seen from there, and the rest of the city comes while driving. What was fetched is kept on the device.

`?detail=lean`, `middle` or `full` sets how finely the city is drawn; without it the device chooses.

## The site

`.github/workflows/site.yml` puts the landing page and the game on [knockdata.com/great-ride-2027](https://knockdata.com/great-ride-2027/) (GitHub Pages) at each push to main.

## A release

A version tag builds, signs and publishes the Mac and the Windows app: `npm version 1.2.3 && git push --follow-tags`.

## No secret in a commit

`npm install` turns on two hooks: [gitleaks](https://github.com/gitleaks/gitleaks) reads each commit before it is made and before it is pushed, and stops it when it holds a key or a password. Install it first: `brew install gitleaks` or `winget install gitleaks`.

## Where the city comes from

The streets and houses are made from [OpenStreetMap](https://www.openstreetmap.org/copyright), © OpenStreetMap contributors, under the Open Database License, and from the City of Stockholm's open data. The road signs are drawn after those on [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:SVG_road_signs_in_Sweden); T16 to T20, T25, G11, G12, H28 and X5 are by มองโกเลีย๔๔, CC BY-SA 4.0.
