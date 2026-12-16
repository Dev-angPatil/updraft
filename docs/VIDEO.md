# Updraft: demo video

The demo video is generated from the real game: a script plays Updraft in Chromium at 1920x1080, records the
screen and the game's own Web Audio, then cuts a trailer-style video with subtitles. You add your voice.

## What the hackathon asks for

- About **3 minutes or less**. Ours runs 2:46.
- **Public** on YouTube, Vimeo or Facebook Video, with the link in the Devpost submission.
  (On YouTube choose *Public* or *Unlisted*; private videos can't be judged.)
- Show the project **working**: real gameplay, not slides alone. About two thirds of ours is live footage.
- No copyrighted music. All sound here is the game's own synthesised audio.
- Earlier editions also gave a "Best Video Submission" prize, so it's worth the polish.

## The cut

| Time | On screen | Sound |
|---|---|---|
| 0:00 | **Cold open**: a VALORANT reveal that blurs into "HIGHER", a League reveal into "OR LOWER?", a round card, the 10, 15 and 20 in-a-row bursts as the sky goes golden, dusk and orbit, then "HOW HIGH CAN YOU GO?" | Game sound effects only |
| 0:05 | Updraft logo, the two buttons | Hook and name |
| 0:18 | Title screen, then a real VALORANT run: reveals, a round change, "5 in a row!", a glowing Cloud9 card, golden and dusk skies, a miss, the gamer tag typed in, the QR code | Gameplay narration |
| 1:29 | Phone: the scanned result card, then League of Legends played by tapping | Take it home, plays on phones |
| 1:53 | Data pipeline: sources → Python + SQLite → `cards.json` → the booth | Real data, offline |
| 2:10 | The dealer: coin-flip code and the before/after answer pattern | Fairness |
| 2:22 | Built in JetBrains Rider, the test run | How it was built |
| 2:37 | Outro: URL, GitHub, data credits and the Riot disclaimer | Sign-off |

Total 2:46.
Exact times for every line are in `game/tools/video/out/narration-cues.md` after a build.

## The script

Read at a steady, upbeat pace (about 150 words a minute). Each line has a slot sized for that pace.

> **[Logo]** Esports booths need a game you get in three seconds and can finish in thirty.
> This is Updraft: higher or lower on real pro stats, with just two buttons.
>
> **[Title screen]** Left button for VALORANT, right for League. Every card is a real 2026 tier-one pro.
>
> **[Gameplay]** Here's a player and their real number. Is the next one higher, or lower?
> Cloud9 players glow, so the home team always stands out.
> Every question is on a clock. Every right answer lifts you into the sky.
> Every few answers the stat changes: kills per map, headshot percentage, kills at Champions.
> Every five in a row it gets harder: closer numbers, a shorter clock, and a higher sky.
>
> **[Miss]** One miss, or running out of time, ends the run.
> Made today's top ten? Type your gamer tag for the board.
> Then scan the QR code to take your result card home.
>
> **[Phone]** Save it or share it. No app, no account, no server.
> It plays on phones too. Tap, or swipe up and down.
>
> **[Data]** Every name and number is real: tier-one stats from Leaguepedia and vlr.gg, loaded into SQLite by a Python pipeline.
> It bakes over five thousand cards ahead of time, so the booth never calls an API, and bad Wi-Fi can't break it.
>
> **[Dealer]** The dealer flips a coin for the direction, and measures difficulty by ranking, not raw ratios.
> So answers never just alternate, and close calls feel fair in every stat.
>
> **[Built with]** We built it all in JetBrains Rider: the TypeScript game, the Python pipeline, and the database.
> Nineteen tests guard the dealer, and a headless browser plays full runs by keyboard, mouse and touch.
>
> **[Outro]** Two buttons. Real stats. One more go.
> That's Updraft. Play it now at updraft-navy dot vercel dot app.

The lines live in `game/tools/video/script.mjs`. Change one there and rebuild: the footage is re-recorded to
fit, and the subtitles follow.

## Make it

```bash
cd game
npm run dev                          # terminal 1: the recorder needs the dev build's state hook
npm run video                        # terminal 2: record every take (~5 min), then cut
```

Output in `game/tools/video/out/`:

| File | Use |
|---|---|
| `updraft-demo-subs.mp4` | Game sound + burned-in subtitles. **Play this while you record your voice.** |
| `updraft-demo-clean.mp4` | No subtitles, for editing elsewhere |
| `updraft-demo.srt` | Upload to YouTube as captions as well |
| `narration-cues.md` | Every line with its timecode |
| `updraft-demo-final.mp4` | After `--voice` (below): the upload |

Re-cut without re-recording: `npm run video:edit`. Re-record one part: `node tools/video/record.mjs run phone`.

## Record your voice

1. Use a headset or USB mic in a quiet, soft room (a wardrobe or a room with curtains beats an empty room).
   Keep the mic a hand's width from your mouth, a little to the side.
2. Play `updraft-demo-subs.mp4` **with headphones** (so the game sound doesn't leak into the mic) and read each
   subtitle as it appears. Start recording a second or two before you press play, and clap once on the first
   frame if you like: the build trims to the video's length either way.
   - Linux: `pw-record --channels=1 voice.wav` while `mpv tools/video/out/updraft-demo-subs.mp4` plays.
   - Audacity works too: record, then trim the silence before the first line so the voice starts at 0:00
     exactly where you pressed play.
3. Mix it in:

   ```bash
   python3 tools/video/edit.py --voice ~/voice.wav
   ```

   This cleans the voice (high-pass, light noise reduction, compression), levels it, ducks the game sound while
   you speak, and normalises the whole mix to -14 LUFS, YouTube's loudness target.

If you'd rather edit by hand, `updraft-demo-clean.mp4` and `updraft-demo.srt` drop straight into Kdenlive
(already installed) or DaVinci Resolve.

## Optional: a real Rider shot

The "Built in JetBrains Rider" part is a title card. A 5-10 second screen recording of Rider (the project open,
`dealer.ts`, the tests passing in Rider's test runner) is stronger proof of the JetBrains requirement. Record it
with `wf-recorder` or OBS and place it over that card in Kdenlive; the voice line already fits it.

## Make it stronger: real-world shots

These need a camera or a person, so the script can't make them. Each one replaces a stretch of screen-only
footage with proof that Updraft works at a real booth. Phone footage is fine; shoot landscape, 1080p.

1. **People playing (10-15 s, the biggest upgrade).** A TV or monitor, two arcade buttons (or two keys taped
   over with paper), a couple of friends taking turns. Get a reaction to a reveal and a hand slapping a button.
   Use it in the cold open or under the "Here's a player and their real number" line.
2. **The QR scan for real (3-5 s).** A phone scanning the run-over QR and the result card appearing. It fits the
   "scan the QR code to take your result card home" line.
3. **Attract mode (3-5 s).** Leave the title screen alone for 25 seconds and the game plays itself. Film it
   with nobody at the booth, then someone walking up and pressing a button. It fits the opening hook.
4. **Rider (5-10 s).** See below.

Place them over the matching lines in Kdenlive using `updraft-demo-clean.mp4`. The narration timing doesn't
change.

## Upload checklist

- [ ] YouTube title: `Updraft: higher or lower on real pro esports stats (Cloud9 x JetBrains Hackathon)`
- [ ] Visibility *Public* (or *Unlisted*), not *Private*; not "made for kids"
- [ ] Upload `updraft-demo.srt` under Subtitles
- [ ] Thumbnail: a frame from the cold open (the "20 in a row" orbit burst works well)
- [ ] Paste the link into the Devpost "Video demo link" field and check it plays while logged out
- [ ] Description: the play link, the GitHub link, and the Riot disclaimer from the README
