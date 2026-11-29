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
Her UI layers only the expression region over the default image, keeping all
hair, clothing and transparent silhouette pixels stable during switches.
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
