# Mia: neutral default portrait

Replaced the previously smiling default portrait using the built-in image_gen tool in identity-preserve edit mode. Calm relaxed brows, closed lips, no visible teeth or smile. Both portraits retain the 1312×1199 transparent RGBA framing.

## Saved assets

- `face.png`: neutral resting/default face, also used for the neutral state.
- `mouth/open.png`: matching neutral speaking state.
- Morph annotations are reviewed in `scripts/precompute_face_morph.py`; regenerate the shared sidecars after changing the source image or annotations.

Previous smiling assets are retained locally under `.local-tools/default-before-neutral/`. The original ten emotion variants are unchanged.

## Final resting prompt

Use case: identity-preserve. EDIT TARGET: supplied transparent default portrait of Mia. Replace ONLY her happy smiling expression with a genuinely NEUTRAL RESTING EXPRESSION. She is calmly listening in an ordinary medical consultation: eyebrows relaxed and level, eyelids naturally relaxed, cheeks not raised, lips gently closed with straight relaxed corners, no visible teeth. No smile, no grin, no smirk, no sadness, no frown, no anger, no worried inner-brow lift. Calm attentive neutrality with a relaxed jaw. Keep forward gaze and upright head exactly unchanged.
LOCK exact 1312x1199 canvas, crop, subject placement and scale, identity and facial proportions, glasses shape and position, every hair curl and hair silhouette, ears, earrings, necklace, burgundy sweater and shoulders, lighting, skin texture and colors. Preserve all pixels outside the facial-expression region wherever possible. Do not recenter, scale, tilt, restyle or change pose. Genuine transparent alpha background, no checkerboard, backdrop, text, watermark, new objects or collage. One full aligned portrait for seamless avatar switching.

## Final speaking prompt

Use case: identity-preserve. EDIT TARGET: supplied newly neutral resting portrait of Mia. Create the matching neutral OPEN SPEAKING state: gently part the lips and lower the jaw a little as if saying a calm conversational "ah". Relaxed straight mouth corners, no smile, grin or happiness, no frown, fear or surprise. Eyes and eyebrows stay exactly neutral and unchanged. A modest natural dark mouth opening, small amount of upper teeth if anatomically needed, no huge jaw drop. Keep the rest of the expression calm and attentive.
Preserve exact original 1312x1199 canvas, crop and framing, subject placement/scale, identity, facial proportions, head orientation and gaze, glasses shape/position, all hair locks and outline, earrings, necklace, burgundy sweater, shoulders, lighting, texture and colors. Change only the mouth and coordinated small lower-cheek/chin/jaw movement for speech. Preserve non-face pixels wherever possible. Genuine transparent alpha background. No backdrop, checkerboard, text, watermark, hands, new objects or collage. One full aligned portrait.

