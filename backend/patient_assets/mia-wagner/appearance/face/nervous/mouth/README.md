# Nervous: open-mouth speech state

`open.png` is the first speech-state variant of `../face.png`. The original emotion
portrait remains the resting state. The nested directory keeps this variant out
of the current top-level emotion image lookup.

Generated with the built-in imagegen tool, using `../face.png` as the edit target.
Final prompt: open the lips moderately as if saying a short natural "ah", with a
small dark mouth interior and a little upper teeth. Retain the nervous expression,
identity, gaze, eyebrows, glasses, head position, hair, jewelry, sweater, original
1312×1199 framing and genuine alpha transparency. Change only the mouth and its
minimal adjoining skin; no smile, surprise, scream, reframing or restyling.

The first experiment used a mouth-only composite. The active `open.png` now reuses
the original full AI result, allowing skin and the rest of the face to participate
in the morph. The raw file is not pixel-identical outside the face; those pixels
are excluded by the renderer, rather than claimed to be unchanged in this file.

`open.png.morph.json` contains reviewed open-mouth, chin, jaw and lower-cheek
landmarks, sharing the resting emotion's triangle topology, with `speechScope`
set to `face`. A fixed face-shaped mask is applied after warping: its exterior
always samples the unchanged resting portrait. This protects the hair/clothing
even where adjacent mesh triangles move. The same feathered outline used for
emotion morphing is reused; there is no mouth-only ellipse in this mode.
Regenerate metadata with `scripts/precompute_face_morph.py`.
The test page `#/speech-preview` drives the closed/open morph from microphone
audio, an audio file, or a manual opening slider.
