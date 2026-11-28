# Audio implementation sources

The PCM conversion, microphone chunking, Web Audio playback queue and interruption
handling in `frontend/src/voice/audio.ts` and `frontend/public/pcm-recorder.worklet.js`
are adapted from the patterns in the official
[xAI voice-agent-web example](https://github.com/xai-org/xai-cookbook/tree/main/examples/voice-agent-web),
especially `client/src/hooks/useAudioStream.ts`. Changes include AudioWorklet
capture, fixed 24 kHz PCM16 LE, scheduled playback, played-duration reports and
cleanup during asynchronous startup. The example's direct provider connection
is replaced with a complete backend proxy and a provider-independent protocol.

The [OpenAI Realtime demo](https://github.com/openai/openai-agents-python/tree/main/examples/realtime/app)
was also consulted as a reference for capture lifecycle and interruption events;
the Agents SDK is not a dependency.

## xAI cookbook license

Beta Testing License

Copyright (c) 2025 X.AI LLC

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:
1. The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.
2. Beta Disclaimer: The Software is provided in a pre-release, beta form and is not a final product. It may contain bugs, errors, or incomplete features, and is intended solely for testing and evaluation purposes.
3. No Support: No support, maintenance, or updates will be provided for the Software. Use of the Software is at your own risk.
The Software is provided "as is", without warranty of any kind, express or
implied, including but not limited to the warranties of
merchantability, fitness for a particular purpose and
noninfringement. In no event shall the authors or
copyright holders be liable for any claim, damages or
other liability, whether in an action of contract, tort
or otherwise, arising from, out of or in connection with
the Software or the use or other dealings in the Software
