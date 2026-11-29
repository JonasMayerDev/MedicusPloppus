# Patient images

## Permanent body, face and emotion images

Place one transparent image (preferably PNG or WebP) in each configured directory:

```text
mia-wagner/
└── appearance/
    ├── body/           # Full body, e.g. patient.png
    └── face/
        ├── default/    # Standard face close-up
        ├── happy/      # Optional face for this emotion
        ├── sad/
        ├── angry/
        ├── fearful/    # Angst
        ├── skeptical/  # Skeptisch
        ├── hopeful/    # Hoffnung
        ├── pain/       # Schmerzen
        ├── nervous/    # uncertain, nervous
        ├── surprised/  # surprised
        ├── disappointed/ # disappointed
        └── dead/       # Legacy state
```

The face uses the current emotion's image, then falls back to `face/default/`.
Mia's ten generated variants are present at `{emotion}/face.png`; see
[mapping and exact generation prompts](mia-wagner/appearance/face/README.md).
Her UI layers only the expression region over the default image. Where matching
precomputed morph metadata is available, expression changes use a 700 ms WebGL
mesh morph. Hair, clothing and the transparent silhouette outside the face stay
anchored to the default portrait.
Missing or failed default images fall back to the standard SVG drawing. Missing
body images fall back to the body drawing. Transparency and aspect ratio are
preserved; no white silhouette is drawn behind a supplied image. These images
are used in the main panel, the inset view and patient selection.

The main body display is calibrated to the supplied 3258×4344 (3:4) PNG,
including its transparent margins, and enlarged to 175% of the previous size.
Use the same centered, front-facing pose and framing for replacement images.
Image and examination targets share one SVG coordinate frame; hand, arm and leg
regions are calibrated in `PatientFigure.tsx` (`PHOTO_TARGETS`). Different poses
or padding require updating those targets. The SVG fallback has separate regions.
Mia Wagner uses her own `MIA_TARGETS`, calibrated directly in the 1086×1448 pixel
coordinates of `mia-wagner/appearance/body/fullbody.png`. Her standard face belongs
in `mia-wagner/appearance/face/default/`, not directly in `appearance/face/`.
Face images share a 320:360 reference frame. Keep face framing consistent across
emotions to avoid jumps when images switch.

One image per directory is intended; if several are present the first filename
in alphabetical order is used. Add or replace files, then reload the page to
refresh the available image URLs. Body/face images are public patient portraits,
separate from diagnostic findings that require a recorded examination.

### Precomputed emotion morphs

Each reviewed Mia face has a `face.png.morph.json` beside its image. These small
files contain 143 corresponding, manually calibrated landmarks, a shared mesh of
260 triangles, a feathered expression mask, and the source image's SHA-256. They
are tracked in Git; the portraits themselves remain local and ignored.

The backend only advertises sidecars whose fingerprint matches the current
image. A replaced portrait therefore falls back to ordinary image display until
its landmarks are reviewed and regenerated. Invalid/missing metadata or unavailable
WebGL also falls back to the existing portrait display. Reduced-motion preferences
disable the animated transition. There is no inference, external CDN, model
download, or new runtime dependency.

Rebuild the reviewed Mia meshes from the project root:

```bash
python3 scripts/precompute_face_morph.py
```

The script uses only Python's standard library. Its annotations refer specifically
to the existing 1312×1199 images, not to arbitrary replacement photos. For changed
portraits, update and visually review `ANNOTATIONS` first; regenerating unchanged
coordinates does not detect new facial features. The script validates the common
topology before writing metadata. The tests additionally check every emotion pair
for triangle foldovers throughout the continuous transition.

Open **`#/morph-preview`** in the app to choose emotions without starting a voice
session. The preview supports automatic cycling and transition durations from
0 to 1600 ms. The same renderer is used in consultations. An interrupted transition
continues from a snapshot of the current image and mesh; rendering stops at rest.
Regular consultations now combine expression morphing with speech animation in
the portrait view and Mia's registered full-body face overlay. The full-body
overlay reuses `FaceFigure`, preserving the same emotion transitions and speech
inputs, and is clipped to the inner face; the body image and examination targets
keep their existing registration. Only the remote patient WebRTC
stream is analyzed; microphone acquisition, user speech events and transcripts
do not drive the mouth. Stop, muted/paused/blocked playback and silence return
the face to its resting expression. The `dead` state never animates speech.

**`#/speech-preview`** is an isolated test for Mia's `nervous` expression. It accepts
a microphone stream or a local audio file, with sensitivity/noise-floor controls
and a manual opening slider. It requires no API key and does not upload audio.

Every living emotion and the default portrait now has a reviewed `mouth/open.png`
and a fingerprinted sidecar generated by the same precompute script. All rest/open
states share the same triangle ordering. Original AI results include cheek/jaw
changes rather than a mouth-only composite. Chin/jaw and lower cheek landmarks
move with the opening. A fixed,
face-shaped mask applied after warping keeps hair, clothing and everything
outside the face anchored to the default portrait in consultations (the nervous
portrait in the isolated test).

Emotion and opening are independent shader inputs: each frame can interpolate
the resting/open images of two emotions simultaneously. A new emotion arriving
mid-transition snapshots both rest and open appearances, preserving speech
continuity rather than freezing one mouth pose. Snapshot textures are transient;
the live renderer limits its prepared GPU texture cache.

`frontend/src/voice/audioMouth.js` accepts any `MediaStream`, including a remote
WebRTC stream, without owning/stopping its tracks. The test page alone owns its
microphone tracks and stops them on Stop/navigation, including late permission
results. RMS energy drives the opening with a noise floor and fast attack/slower
release; this is amplitude-based animation, not phoneme or viseme recognition.
Files play through the same Web Audio graph used for measurement. The shader's
continuous blend mode does not allocate transition snapshots per audio frame.

## Examination images

Put real findings in the matching patient/action directory, for example:

```text
patient_assets/
└── mia-wagner/
    ├── body/
    │   ├── left_hand/
    │   │   ├── 01_front.jpg
    │   │   └── 02_back.jpg
    │   ├── right_hand/
    │   ├── left_arm/
    │   ├── right_arm/
    │   ├── head/
    │   ├── chest/
    │   ├── abdomen/
    │   ├── left_leg/
    │   └── right_leg/
    └── diagnostics/
        ├── xray/
        ├── ultrasound/
        ├── mri/
        ├── blood_count_small/   # report.json, a structured lab report
        └── blood_count_full/    # report.json
```

The patient directory uses the persona ID from `backend/voice/patient.py`.
Left/right always means the patient's side. Supported images: PNG, JPG/JPEG,
WebP, GIF and AVIF. Any number of files can be placed directly in an action's
directory. Views are sorted by filename, so numeric prefixes control their order.
Nested directories, `.gitkeep`, SVG and other documents are ignored.

An empty/missing action directory displays “No abnormal findings” after consent
instead of an image finding.
No findings are supplied by default. Images are served only through recorded,
successful diagnostic events, and can be reopened after finishing a consultation.
Keep existing filenames available if historical findings should remain accessible.

`PATIENT_ASSETS_DIR` can override this root. Development uses the mounted backend
directory, so adding images requires no rebuild. Release images include the files
present at build time; alternatively mount this asset directory read-only.
