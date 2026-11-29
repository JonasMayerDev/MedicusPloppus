# default: speaking state

The default pair has since been replaced by a calm, non-smiling neutral portrait
and its matching speaking state. Current prompts are in [../README.md](../README.md).
The generation prompt below describes the earlier smiling version.

`open.png` was generated with the built-in imagegen tool using `../face.png` as the edit target. It is paired with the resting portrait; the app composites only the face region, preserving original hair and clothing. The adjacent precomputed morph metadata shares the global emotion mesh. These images stay local, as do the other patient portraits.

## Generation prompt

Use case: identity-preserve. EDIT TARGET: supplied default portrait of Mia. Create the OPEN speaking state paired with this exact portrait. Emotion: the source's relaxed friendly expression: preserve its eyes and brows, open the jaw below the upper teeth for a spoken ah, visibly different from the existing smile, no exaggerated laugh. Natural conversational mouth opening, believable dark mouth interior and a little upper teeth; coordinated subtle lower-cheek/chin/jaw movement within the face. Preserve identity, emotion, facial proportions, gaze, glasses geometry/position, straight head pose, exact 1312x1199 canvas, crop, framing, subject placement and scale. Keep all hair strands, silhouette, ears, jewelry, sweater, shoulders, lighting and colors outside the face unchanged. No head movement, reframe, zoom, extreme jaw drop, extra objects, text, watermark or collage. Genuine alpha-transparent background. Single full aligned portrait.
