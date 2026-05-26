# 〰️ reverie — chrome extension

> slowed · reverb · pitch for any video in your browser

processes audio from any tab in real time using the Web Audio API. no downloads, no backend, no export — just open youtube or soundcloud and hit the extension.

![manifest](https://img.shields.io/badge/Manifest-V3-blue?style=flat-square)
![platform](https://img.shields.io/badge/Chrome-Extension-yellow?style=flat-square&logo=googlechrome)

---

## works on

- youtube
- soundcloud
- spotify web
- twitch
- vimeo
- anything with a `<video>` or `<audio>` element

## features

- speed control (0.5x - 1.5x) with native `playbackRate` — zero latency
- reverb via programmatically generated convolution impulse response
- quick presets: slowed, dreamy, deep, lofi, nightcore
- settings persist across page navigations
- dark monospaced UI

## install (dev)

1. clone this repo
2. open `chrome://extensions`
3. enable developer mode (top right)
4. click load unpacked
5. select this folder

## how it works

the content script finds the `<video>` element on the page and routes it through a Web Audio API graph:

```
<video> element
    ↓
MediaElementAudioSourceNode
    ├── dryGain ──────────────────┐
    └── ConvolverNode (reverb)    ├── AudioDestination
         └── wetGain ─────────────┘

speed: video.playbackRate (native, no latency)
```

no audio is downloaded or stored. everything happens in the browser tab.
