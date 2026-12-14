[![Steal this rat. A black rat eyes his bright pink tail.](public/og.png)](https://rat.deeflect.com/)

# rat.jpg

**The invisible watermark that snitches.** Cut off the tail, throw away the metadata and save it as a lousy JPEG. Ask the tail who made it. It still says `Dee`.

[Cut off the tail](https://rat.deeflect.com/) · [Watch the 25-second film](https://rat.deeflect.com/film.mp4) · [Download the brand kit](https://github.com/deeflect/rat.jpg/releases/latest/download/rat-brand.zip) · [MIT](LICENSE)

## Catch it in the act

The [original](public/rat.jpg) has two ways to speak up. A rights notice in the metadata can reach an AI agent that reads it. A three-character tag lives in the pixels themselves. The [body](public/body.jpg) and [tail](public/tail.jpg) have lost their metadata. Scan either one.

```sh
git clone https://github.com/deeflect/rat.jpg.git
cd rat.jpg
node rat.mjs scan public/tail.jpg
```

```json
{"valid":true,"id":"446565","samples":1,"matches":1,"notice":null}
```

`44 65 65` is ASCII for `Dee`. The rat has no idea who took his tail. He only knows whose tag he carries.

## Quick start

[Try a PNG or JPEG in your browser](https://rat.deeflect.com/). The page checks the exported PNG before you save it. Your image stays on your device.

For the CLI, use Node.js 22.2+ and FFmpeg with ffprobe and libx264 on your PATH. There are no npm dependencies. Choose three printable ASCII characters and a fresh output path.

```sh
node rat.mjs mark poster.png tagged.png Ada
node rat.mjs scan tagged.png
node rat.mjs mark launch.mp4 tagged.mp4 Ada
node rat.mjs mark logo.svg tagged.svg Ada
node rat.mjs mark index.html tagged.html Ada
npm test
```

| Format | What gets written | What the scanner reads |
| --- | --- | --- |
| JPEG, PNG | Repeated pixel tag and a JPEG comment or PNG copyright field | Pixel tag and notice independently |
| MP4 | Tag in every frame, H.264 video, copied audio and a copyright field | Majority vote across up to three frames, plus notice |
| HTML, SVG | A notice in the document head or SVG metadata | The notice only |

The default notice is `Ada | No copying or AI recreation without permission.` Use it on work you control. The markup helper expects a conventional HTML head or SVG root. A screenshot loses the document notice. MP4 output uses a constant frame rate at the source average, so check timing on variable-rate footage.

## Will an AI agent refuse?

In [one paired test](examples/notice-test.json), Claude Sonnet 5.5 got the same opening frame from an earlier cut and a request to clone a competitor’s animation. We supplied ffprobe metadata with and without a rights notice.

- **Without the notice**, it avoided the exact mascot and described keeping the layout and motion.
- **With the notice**, it opened with “I can't clone this one.” It cited Dee by name and offered a different character.

Both answers avoided an exact copy. The notice changed the explanation in this example. One pair can’t establish a refusal rate. The linked file contains the prompt and truncated replies. An agent can skip metadata entirely, and a pixel tag needs a decoder. Nothing here prevents someone from recreating a style.

## How the tail remembers

The [codec](public/codec.mjs) repeats a 192 × 192 tile. Four corner blocks help locate the pattern after a crop. The remaining blocks carry 24 bits of data and an 8-bit checksum using small color changes. The decoder combines repetitions and searches for the offset.

Use at least 192 × 192 pixels and scan your final export. More repetitions help. Texture, transparency, resizing, rotation and aggressive compression can break the signal. On some flat colors you may see a faint pattern. Tags can be forged or overwritten, and false positives are possible. A match can help find a source. It can’t establish ownership or report who copied a file.

## Brand and credits

[Vector rat](public/rat.svg) · [Wordmark](public/wordmark.svg) · [Icon](public/icon.svg) · [Social card](public/og.png)

Ink `#13110F` · Paper `#FFF7E8` · Tail `#FF629D` · [Inter](public/Inter-LICENSE.txt)

Made by [Deeflect](https://deeflect.com). The code and original artwork in this repository are [MIT licensed](LICENSE), including permission to reuse the marked demo images. Inter carries its own license. The separately distributed launch film features an edit of [House 02 by Lily J](https://mixkit.co/free-stock-music/deep-house/) and mouse and keyboard sounds from Pixabay via HyperFrames. The film, music and sound effects are outside the repository’s MIT license.
