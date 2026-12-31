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

- **Main monitor:** your projects as bubbles that tell you what's new, what's next, and what you track each day. Press space to talk.
- **Portrait monitor:** your day on telegraph wires. Every wire is an hour, and every bird is a plan.
- The flock, your voice's ripples and anything you drag carry on from one screen to the other.
- Move the mouse near the flock and it scatters.
- Dayflock finds your screens and their positions by itself. The portrait one can be on either side.
- **Only one monitor?** Both layouts share it. You can also keep Dayflock on just the vertical one: open Settings (the gear, top right) and turn off **Use both monitors**.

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

## Projects

Each project floats on the Today screen as a bubble. Press one to open its page, drag it to move it, or press the small **+** bubble to make a new one. A project's page has its tasks and a chat with Claude. The menu at the top of the chat picks the model, opens the project's notes and CLAUDE.md, chooses its folder and starts afresh. Choose the project's folder and you can say "read my ideas file and write the next script". Claude does the work there and keeps the task list up to date.

It uses your own [Claude Code](https://claude.com/claude-code) with your own settings. Anything those settings don't already allow, such as changing a file or running a command, waits on screen until you press **Allow** or **No**.

## Google Calendar and Microsoft To Do

Open **Settings** (the gear, top right) to connect them. Events and tasks show up beside your other plans and refresh every few minutes. Google Calendar is only read. Ticking a To Do task in Dayflock ticks it there too.

Dayflock has no server of its own, so you make your own free app ID with Google or Microsoft once. Settings shows the steps, and Claude can walk you through them. Microsoft asks for an Azure account to do this.

## Connect your AI

![Cards for someone bulking, made by asking](docs/gym.webp)

Dayflock has a connector (an MCP server), so Claude or any other AI that supports MCP on your computer can use it. Then you can just say what you want:

- "I'm bulking. My weight is 78 kg and I want to reach 85."
- "I'm reading Atomic Habits. Give me a card for it."
- "Move tomorrow's gym to 7 and hide the steps card."

It logs your numbers, changes your plans, and makes new cards while you watch. If no ready-made card fits, it can code one.

### Talk to Claude inside Dayflock

If you have [Claude Code](https://claude.com/claude-code) installed and signed in, open the **Chat** page (press 6) and choose **Use my Claude**. Now press space and talk like you would to a person: "gym at 6, no wait, make it 7, and I weigh 78 kilos". Claude does it and answers on the glass. The **Chat** page keeps the conversation. Paste text or pictures with Ctrl+V, or drop files in. It uses your own Claude account and receives the words you say, not the audio. Outside a project's chat it can only touch Dayflock.

### Connect another AI app

**The easy way:** give your AI [PROMPT.md](PROMPT.md). It works best with one that can run commands and read files, such as [Claude Code](https://claude.com/claude-code).

**By hand, in Claude Code:** use your own path to the folder.

```
claude mcp add --scope user dayflock -- node "C:/path/to/dayflock/src/connector/server.mjs"
```

**By hand, in Claude Desktop, Cursor and others:** add this to the app's MCP settings, then restart the app.

```json
{
  "mcpServers": {
    "dayflock": { "command": "node", "args": ["C:/path/to/dayflock/src/connector/server.mjs"] }
  }
}
```

AI chats that only run in a browser or on a phone can't reach your computer, so they can't connect.

Every change an AI makes shows up with an **Undo** button. Cards it codes run in a sealed frame with no internet, microphone or files.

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
| `1` to `4`, `6` | Today, week, year, notes, chat |
| `T` | Change the wallpaper |
| `M` | Sound on or off |
| `F11` | Full screen or windows |
| `Ctrl` `Q` | Quit |

## Your data

Everything stays on your computer, in the `data` folder next to the code. Your voice is turned into words on your own machine by [Whisper](https://github.com/openai/whisper), and no audio is sent anywhere. The only download is the speech model, from Hugging Face: Whisper large-v3 turbo (about 1.5 GB, once) on computers with a graphics card, or the small English Whisper otherwise. Sign-ins are locked with your computer's own key store.

If you connect an AI, whatever it reads from your planner goes to the company that runs that AI, like anything else you tell it. If you connect Google Calendar or Microsoft To Do, Dayflock talks to them directly from your computer. Until you connect something, it sends nothing.

## How it works

- [Electron](https://www.electronjs.org) opens one window per screen. The main process holds the plans and tells every window about each change.
- The wallpaper, flock and glass are WebGL. The scene is drawn first, then every pane reads it back, bent at the edges and frosted in the middle, so birds passing behind blur like the photo does.
- Each bird's position is a formula of the time and its place on the whole desktop, so every window can draw its own part and they always match.
- Speech runs through [Transformers.js](https://github.com/huggingface/transformers.js), on the graphics card when there is one.
- Unless you talk to Claude, plans are understood by plain rules plus [chrono-node](https://github.com/wanasit/chrono), in [src/shared/parse.mjs](src/shared/parse.mjs).
- **Talk to Claude** runs your own copy of Claude Code in the background, in [src/main/assistant.mjs](src/main/assistant.mjs). For the planner it gets Dayflock's tools and nothing else. For a project it works in that folder and asks you first. The calendar and to-do sync is in [src/main/outside.mjs](src/main/outside.mjs).
- The connector is in [src/connector](src/connector). It reaches the open app through a named pipe on your computer, not a network port, and edits the saved file when the app is closed.
- There is no build step. Change a file and start it again. `npm test` runs the tests.

Tested on Windows 11. It should also run on macOS and Linux, but that has not been tried yet.

## Licence

[MIT](LICENSE). That covers the code. Two things have their own terms:

- The font, Albert Sans, is under the SIL Open Font License.
- The photos are from Unsplash, under the [Unsplash License](https://unsplash.com/license): [fjord](https://unsplash.com/photos/ZrOykAWzLaM) by Jay Mantri, [cliff](https://unsplash.com/photos/X8cCXtlTQUo) by Darya Tryfanava, [mist](https://unsplash.com/photos/oJxoDn1NfZQ) by Martin Bennie, and [sunrise](https://unsplash.com/photos/vOn3QuTNhDE) by William Croucher.
