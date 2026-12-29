# Dayflock

A planner you talk to. Say everything on your mind, and each thought turns into a bird that flies to its place in your week, crossing from one monitor to the other on the way. Everything sits on panes of glass over a mountain photo, and the glass bends whatever is behind it.

![Talking to Dayflock: words appear, then birds carry each plan to the second monitor](docs/demo.webp)

## Run it

You need [Node.js](https://nodejs.org) 20 or newer and [Git](https://git-scm.com).

```
git clone https://github.com/AbdulMannan19/dayflock.git
cd dayflock
npm install
npm start
```

After the first time, `npm start` is all you need.

The first time you talk, Dayflock downloads a speech model (about 200 MB, one time). After that it works offline.

## Two monitors, one flock

![Both screens with the fjord wallpaper](docs/fjord.webp)

- **Main monitor:** the glass orb you talk to, what's next, and what you track each day.
- **Portrait monitor:** your day on telegraph wires. Every wire is an hour, and every bird is a plan.
- The flock, your voice's ripples and anything you drag carry on from one screen to the other.
- Move the mouse near the flock and it scatters.
- Dayflock finds your screens and their positions by itself. The portrait one can be on either side.
- **Only one monitor?** Both layouts share it.
- **A third small screen,** like one built into a PC case, can show the time and what's next. Turn it on in the menu.

## What you can say

| Say | What happens |
| --- | --- |
| "Dentist Tuesday at 4pm" | A bird lands on Tuesday |
| "Gym every Friday at 6" | It repeats every week |
| "I drank two glasses of water" | The pane fills with water |
| "I slept seven and a half hours" | The moon moves along the dial |
| "This year I want to run a marathon" | A new goal for the year |
| "Note to self, the parcel is next door" | A note |

Say it all in one go if you like. Dayflock splits it up. When you finish a plan, click its bird and it joins the flock.

![The week](docs/week.webp)
![Goals, eight parts of life, and every day of the year](docs/year.webp)

## Four wallpapers

Press `T` to change it. The colours follow the photo.

![Cliff](docs/cliff.webp)
![Mist](docs/mist.webp)
![Sunrise](docs/sunrise.webp)

To use your own, replace a photo in [src/wallpapers](src/wallpapers) and set its colours in [src/ui/skies.js](src/ui/skies.js).

## Keys

| Key | Does |
| --- | --- |
| `Space` | Start or stop talking |
| `/` | Type instead |
| `1` `2` `3` `4` | Today, week, year, notes |
| `T` | Change the wallpaper |
| `M` | Sound on or off |
| `F11` | Full screen or windows |
| `Ctrl` `Q` | Quit |

## Your data

Everything stays on your computer, in the `data` folder next to the code. Your voice is turned into words on your own machine by [Whisper](https://github.com/openai/whisper), and no audio is sent anywhere. The only download is the speech model, from Hugging Face.

## How it works

- [Electron](https://www.electronjs.org) opens one window per screen. The main process holds the plans and tells every window about each change.
- The wallpaper, flock and glass are WebGL. The scene is drawn first, then every pane reads it back, bent at the edges and frosted in the middle, so birds passing behind blur like the photo does.
- Each bird's position is a formula of the time and its place on the whole desktop, so every window can draw its own part and they always match.
- Speech runs through [Transformers.js](https://github.com/huggingface/transformers.js), on the graphics card when there is one.
- Plans are understood by plain rules plus [chrono-node](https://github.com/wanasit/chrono), in [src/shared/parse.mjs](src/shared/parse.mjs).
- There is no build step. Change a file and start it again. `npm test` runs the tests.

Tested on Windows 11. It should also run on macOS and Linux, but that has not been tried yet.

## Licence

[MIT](LICENSE). That covers the code. Two things have their own terms:

- The font, Albert Sans, is under the SIL Open Font License.
- The photos are from Unsplash, under the [Unsplash License](https://unsplash.com/license): [fjord](https://unsplash.com/photos/ZrOykAWzLaM) by Jay Mantri, [cliff](https://unsplash.com/photos/X8cCXtlTQUo) by Darya Tryfanava, [mist](https://unsplash.com/photos/oJxoDn1NfZQ) by Martin Bennie, and [sunrise](https://unsplash.com/photos/vOn3QuTNhDE) by William Croucher.
