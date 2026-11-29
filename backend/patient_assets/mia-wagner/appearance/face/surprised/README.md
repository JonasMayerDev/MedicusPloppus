# Mia: negative surprise

The resting and speaking portraits were revised using the built-in image_gen tool in identity-preserve edit mode. Both retain the 1312×1199 transparent RGBA framing. Expression: startled and dismayed by unwelcome news, without a delighted smile. The previous portraits are retained locally under `.local-tools/surprise-before/`.

## Saved assets

- `face.png`: revised resting portrait.
- `mouth/open.png`: matching negative-surprise speaking portrait.
- Matching `.morph.json` landmarks were reviewed and regenerated with the shared mesh via `scripts/precompute_face_morph.py`.

## Final resting-portrait prompt

Use case: identity-preserve. EDIT TARGET: supplied transparent SURPRISED portrait of Mia. Revise ONLY the facial expression from cheerful amazement to NEGATIVE SURPRISE: she just heard unexpected, unwelcome news, a restrained "oh no / wait, what?" response. Moderately widened eyes, slightly raised eyebrows with subtle inward tension, tense lower eyelids, lips slightly parted with the corners straight or faintly downturned. No smile, no delighted or excited expression, no happy upturned mouth corners, no exaggerated panic or scream. Keep this distinct from grief and full fear: startled, taken aback and dismayed.
LOCK the exact original 1312x1199 canvas, crop, camera and subject position/scale. Preserve Mia's identity, facial proportions, straight head orientation, forward gaze, glasses frame/lens shape and position, all hair locks and hair outline, earrings, necklace, burgundy sweater, shoulders, lighting, skin texture, colors and alpha silhouette. Only facial muscles, eyebrows, eyelids and lips change. Preserve non-face pixels wherever possible. This is a seamless avatar expression replacement. Genuine transparent alpha background, no backdrop, checkerboard, text, watermark, new objects or collage. One full aligned portrait.

## Final speaking-portrait prompt

Use case: identity-preserve. EDIT TARGET: the supplied revised NEGATIVE SURPRISE portrait of Mia. Create its paired OPEN SPEAKING state. Preserve the exact same startled, dismayed reaction to unwelcome news: subtle inward brow tension, widened eyes, no delight or smile. Open the mouth only moderately more for a spoken "oh" or "what", with tense straight/slightly downturned mouth corners, natural dark mouth interior and a little upper teeth. No cheerful grin, no scream, no large jaw drop. Other than this small mouth/jaw speaking movement, preserve every facial feature and the expression.
LOCK exact 1312x1199 canvas, original crop and placement/scale, identity/proportions, glasses geometry/position, head angle and gaze, every hair curl and silhouette, ears, jewelry, necklace, burgundy sweater, shoulder outlines, lighting, texture and colors. Keep all non-face pixels unchanged wherever possible. Genuine transparent alpha background; no extra objects, hands, text, checkerboard, backdrop, watermark or collage. One aligned portrait.

