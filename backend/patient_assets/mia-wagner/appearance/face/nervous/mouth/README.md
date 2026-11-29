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

The raw AI edit also changed pixels elsewhere. The final file therefore transfers
only its mouth region onto the exact original: an ellipse centered at (672, 610),
horizontal radius 100 px, vertical radius 66 px. Smoothstep feathering runs from
72% to 100% of the radius; original alpha is retained everywhere.

Validation: 1312×1199 RGBA; every decoded pixel outside that ellipse is identical
to `../face.png`, including all hair, eyes, brows, clothing and background pixels.
The full alpha channel is also identical. Mouth landmarks and audio animation
have not yet been added for this state.
