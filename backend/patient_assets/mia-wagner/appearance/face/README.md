# Mia: expression variants

The default portrait has since been replaced with a non-smiling neutral resting
face and matching speaking state. See [the neutral default notes](default/README.md).
The ten variants below were originally generated from the earlier smiling base.

The surprise pair has since been revised from cheerful amazement to negative
surprise. See [the current surprise prompts](surprised/README.md); the prompt
below for that expression documents its original generation.

Generated with the built-in image_gen tool (identity-preserve edit mode), one emotion per call, always using `default/face.png` as the edit target. Original framing: 1312×1199, transparent RGBA. Pain was refined once to replace an overly smiling grimace with a clear closed-mouth wince.

The application keeps the original hair, clothing, outline and framing, and overlays only a softly masked inner-face region. Generated full portraits can contain small non-face variations; the UI mask prevents those from jumping between expressions. The previous expression stays visible until the next image loads. The default image is unchanged. Regenerate the variants and check the mask if changing the original portrait/framing.

All images remain ignored by Git. `dead` is retained as a legacy supported state; this set contains the ten requested living expressions.

The adjacent `face.png.morph.json` files add matching, manually reviewed landmarks
and a shared triangle mesh for animated expression transitions. The backend checks
each image fingerprint before serving its metadata. See the [image guide](../../../README.md#precomputed-emotion-morphs)
for regeneration and the `#/morph-preview` page for a manual comparison.

| Display label | Saved image |
| --- | --- |
| Neutral (Grundzustand) | `default/face.png` mit `default/mouth/open.png`; der alte unkalibrierte Platzhalter in `neutral/` wird bei vorhandenen Standard-Morph-Daten durch dieses vollständige Paar ersetzt. |
| Freude | `happy/face.png` |
| Trauer | `sad/face.png` |
| Wut | `angry/face.png` |
| Angst | `fearful/face.png` |
| Skeptisch | `skeptical/face.png` |
| Hoffnung | `hopeful/face.png` |
| Schmerzen | `pain/face.png` |
| Unsicher/Nervös | `nervous/face.png` |
| Überraschung | `surprised/face.png` |
| Enttäuscht | `disappointed/face.png` |

## Speech variants

All ten living emotions plus the standard view have an open speech state. Nervous
reuses the first generated image; the other ten were generated with the built-in
imagegen tool, each using its own resting emotion portrait as the edit target.
All are 1312×1199 RGBA. Runtime face masking preserves default hair/clothing;
the original AI files themselves can contain changes outside the face.

| Resting portrait | Open speech image | Exact generation prompt |
| --- | --- | --- |
| `default/face.png` | `default/mouth/open.png` | [Prompt](default/mouth/README.md) |
| `happy/face.png` | `happy/mouth/open.png` | [Prompt](happy/mouth/README.md) |
| `sad/face.png` | `sad/mouth/open.png` | [Prompt](sad/mouth/README.md) |
| `angry/face.png` | `angry/mouth/open.png` | [Prompt](angry/mouth/README.md) |
| `fearful/face.png` | `fearful/mouth/open.png` | [Prompt](fearful/mouth/README.md) |
| `skeptical/face.png` | `skeptical/mouth/open.png` | [Prompt](skeptical/mouth/README.md) |
| `hopeful/face.png` | `hopeful/mouth/open.png` | [Prompt](hopeful/mouth/README.md) |
| `pain/face.png` | `pain/mouth/open.png` | [Prompt](pain/mouth/README.md) |
| `nervous/face.png` | `nervous/mouth/open.png` | [Prompt and provenance](nervous/mouth/README.md) |
| `surprised/face.png` | `surprised/mouth/open.png` | [Prompt](surprised/mouth/README.md) |
| `disappointed/face.png` | `disappointed/mouth/open.png` | [Prompt](disappointed/mouth/README.md) |

The generated image only defines the full-open endpoint. The actual opening
follows patient audio energy continuously. Existing open resting smiles/surprise
remain stationary at silence, rather than forcing a new closed-mouth emotion.
No speaking image is generated or used for the legacy `dead` state.

## Final emotion prompts

### Freude (happy)

Use case: identity-preserve. EDIT TARGET: supplied original transparent portrait of Mia. Change only her facial expression to JOY / FREUDE: warm genuine happiness and relief, a natural open smile showing the same upper teeth as the reference, smile corners slightly lifted, cheeks raised and eyes softly bright with believable smile crinkles. Keep realistic intensity, no laughing head movement or exaggerated grin. Preserve exactly the original 1312x1199 canvas, crop and subject position/scale, identity and face proportions, original straight head pose and forward gaze, glasses frame/lens geometry and position, every hair curl and overall hair silhouette, ears, jewelry, necklace, burgundy sweater, shoulder outline, lighting, skin texture and color. Only the facial muscles, brows, eyelids and lips may change. Non-face pixels should stay identical wherever possible. No reframe, zoom, restyling or pose change. Genuine alpha-transparent background, no checkerboard, scene, text, watermark or extra objects. Single portrait for seamless expression switching.

### Trauer (sad)

Use case: identity-preserve. EDIT TARGET: the supplied transparent portrait of Mia. Create one expression variant for an interactive medical-patient avatar: SADNESS / TRAUER. Change ONLY the expression inside the face: gently raised inner brows, slightly lowered eyelids, subtly downturned mouth corners, closed lips, plausible subdued sadness. Not crying theatrically. Preserve exactly the original woman's identity, facial proportions, glasses frame and lens position, head angle, direct gaze direction, hair silhouette and every hair lock, ears, earrings, necklace, burgundy sweater, shoulders, lighting, skin texture, camera, crop and subject placement. Original canvas 1312x1199: keep this exact landscape portrait framing and the same transparent silhouette; no recentering, scaling, new pose or zoom. This will be switched with the original image at the same screen coordinates; all non-expression pixels should remain identical wherever possible. Genuine transparent alpha background, no backdrop, checkerboard, text, watermark, border, additional objects or hands. Output a single full-frame portrait, not a collage.

### Wut (angry)

Use case: identity-preserve. Edit target: the supplied original transparent portrait of Mia. Create ONLY this facial-expression variant: ANGER / WUT: natural controlled anger, eyebrows drawn down and inward, narrowed eyes with direct forward gaze, tense mouth with firmly closed lips, slight jaw tension. Convincing patient who feels disrespected, not a cartoon or screaming. LOCK all other details to the original: exact 1312x1199 canvas and original crop, identity, facial proportions, eye/glasses positions, straight head angle, hair outline and every curl, ears, earrings, necklace, burgundy sweater, shoulders, lighting, colors, skin texture and transparency silhouette. Do not move, scale, rotate, reframe, restyle or redraw hair and clothing. This is a seamless expression swap for the same avatar; only facial muscles, eyebrows, eyelids and lips may change. Genuine transparent alpha background; no scenery, checkerboard, text, watermark or new objects. One portrait, no collage.

### Angst (fearful)

Use case: identity-preserve. EDIT TARGET: supplied original transparent portrait of Mia. Change ONLY the facial expression: FEAR / ANGST: natural visible fear about an impending medical procedure. Upper eyelids raised, eyes somewhat widened, inner eyebrows lifted and drawn together, lips lightly parted with tension. No scream, no cartoon exaggeration, no tears. Keep direct forward gaze and head absolutely straight. Invariants: same exact 1312x1199 pixel canvas, original crop, subject position and scale; same woman and facial proportions; glasses and lenses fixed at the original position and shape; identical hair silhouette and all curls, ears, jewelry, necklace, burgundy sweater, shoulders, lighting, colors and skin texture. Change facial muscles, eyebrows, eyelids and lips only. No head movement, pose change, zoom, reframe, hairstyle change, new objects, text, watermark or collage. Seamless same-position avatar expression replacement with genuine transparent alpha background. Preserve all pixels outside the inner face wherever possible.

### Skeptisch (skeptical)

Use case: identity-preserve. EDIT TARGET: original transparent portrait of Mia. Change only her facial expression to SKEPTICISM / SKEPTISCH: a restrained, questioning, unconvinced expression. One eyebrow slightly raised, the other relaxed, eyes gently narrowed with direct forward gaze, closed lips with a tiny asymmetric doubtful mouth corner. Not angry, not smiling, do not tilt the head or move the glasses. Preserve exactly the 1312x1199 canvas, original crop and subject placement/scale, same identity and face proportions, original straight head pose, fixed glasses geometry and position, hair silhouette and every curl, jewelry, necklace, burgundy sweater, shoulder outline, lighting and texture. Only eyebrows, eyelids, facial muscles and lips may change. Keep pixels outside the face identical wherever possible. Intended for seamless switching with the original: do not reframe, rescale, move or regenerate the hairstyle/clothing. Genuine alpha-transparent background, no checkerboard, backdrop, text, watermark or extra objects. Single portrait.

### Hoffnung (hopeful)

Use case: identity-preserve. EDIT TARGET: supplied original transparent portrait of Mia. Change ONLY the facial expression: HOPE / HOFFNUNG: quietly hopeful, cautiously optimistic that treatment can help. Soft relaxed eyes with a subtle brightening, gently lifted inner brows, a small tentative CLOSED-LIP smile, a little vulnerability. Distinguish this from broad happy joy: no teeth, no exuberant grin, no head movement. Invariants: exact original 1312x1199 canvas, crop, placement, scale and straight head pose; identical woman, face structure, fixed glasses, hair outline and every curl, jewelry, necklace, burgundy sweater and shoulders, lighting, skin texture, colors and alpha silhouette. Keep everything outside the face unchanged wherever possible. Do not zoom, reframe, tilt, restyle or add anything. The asset is switched seamlessly with the original patient avatar. Truly transparent alpha background, no backdrop/checkerboard/text/watermark. One portrait only.

### Schmerzen (pain)

Use case: identity-preserve. EDIT TARGET: the supplied original transparent portrait of Mia. Produce a PHYSICAL PAIN / SCHMERZEN expression. Important correction: NOT a toothy smile, NOT a grin. Give her a clear involuntary pain wince: both eyelids squeezed almost closed, eyebrows drawn down and inward, a small wrinkle at the nose bridge, cheeks tensed, lips pressed firmly CLOSED and slightly drawn asymmetrically with downturned corners. There must be no visible happy smile or exposed smiling teeth. Keep the head upright without tilt and the body entirely still. This is moderate acute discomfort, not injury or screaming.
Preserve the exact original 1312x1199 canvas and crop, subject scale and position, identity, facial proportions, glasses fixed in their original position and shape, every hair curl and hair silhouette, ears, jewelry, necklace, burgundy sweater, shoulders, light and skin texture. Change only facial muscle expression. Keep non-face pixels identical wherever possible. Genuine transparent alpha background. No additions, text, watermark, checkerboard, backdrop or collage. Single portrait for seamless expression swapping.

### Unsicher/Nervös (nervous)

Use case: identity-preserve. EDIT TARGET: supplied original transparent portrait of Mia. Change only the facial expression to UNCERTAIN / NERVOUS / UNSICHER-NERVÖS: a subtle uneasy, hesitant patient expression. Inner brows gently lifted and slightly drawn together, eyes open normally with mild tension (NOT wide fear), lips pressed together lightly with a tiny asymmetrical tight mouth, faint tension in the cheeks. No confident smile and no teeth. Keep head perfectly straight and gaze forward; no lip biting or hand gestures. Lock the original 1312x1199 canvas/crop, subject scale/placement, facial identity and proportions, head angle, glasses position and geometry, hair silhouette and every curl, ears, earrings, necklace, burgundy sweater, shoulder outlines, lighting and skin texture. Only facial muscles, eyebrows, eyelids and lips may change. Preserve all other pixels wherever possible. No recentering, zoom, reframing or pose change. Genuine transparent alpha background; no text, backdrop, checkerboard, watermark or extra objects. A single same-position avatar portrait.

### Überraschung (surprised)

Use case: identity-preserve. EDIT TARGET: original transparent portrait of Mia. Change only the expression to SURPRISE / ÜBERRASCHUNG: a natural moment of unexpected news. Both eyebrows raised, eyelids opened wider, mouth softly open in a small rounded 'oh'. The expression should be surprised, not frightened: no inner-brow anguish, no tense grimace. Head remains perfectly straight, gaze directly forward. Keep exactly the original 1312x1199 canvas, crop, subject placement and scale, facial identity and proportions, head orientation, glasses shape/position, hair silhouette and every curl, jewelry, necklace, burgundy sweater and shoulders, light, skin texture and colors. Only facial muscles, eyebrows, eyelids and lips may change. Non-face pixels must remain unchanged wherever possible. No tilt, reframe, scaling or pose change. True alpha-transparent background, no checkerboard or backdrop. Single same-position avatar portrait, no text/watermark/new objects.

### Enttäuscht (disappointed)

Use case: identity-preserve. EDIT TARGET: original transparent portrait of Mia. Change ONLY her facial expression: DISAPPOINTMENT / ENTTÄUSCHT: clearly let down by unmet expectations, a mild resigned expression. Slightly lowered eyelids, subtle inner-brow lift, relaxed yet faintly downturned closed mouth with a little lip compression. Less sorrowful than grief, not worried/fearful and not angry. No smile, tears, head tilt, averted gaze or slumped shoulders. Keep the exact original 1312x1199 canvas, crop, scale and position, same face proportions/identity, straight head pose and forward gaze, fixed glasses geometry and position, identical hair silhouette and curls, ears, jewelry, necklace, burgundy sweater, shoulders, lighting and skin texture. Preserve non-face pixels wherever possible. No new pose, reframing, zoom or restyling. Genuine transparent alpha background, no scene, checkerboard, text, watermark or additional objects. Single portrait intended for a seamless same-position expression swap.

