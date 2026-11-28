# Patient images

## Permanent body, face and emotion images

Place one transparent image (preferably PNG or WebP) in each configured directory:

```text
alex_morgan/
└── appearance/
    ├── body/           # Full body, e.g. patient.png
    └── face/
        ├── default/    # Standard face close-up
        ├── happy/      # Optional face for this emotion
        ├── sad/
        ├── angry/
        └── dead/
```

The face uses the current emotion's image, then falls back to `face/default/`.
Missing or failed default images fall back to the standard SVG drawing. Missing
body images fall back to the body drawing. Transparency and aspect ratio are
preserved; no white silhouette is drawn behind a supplied image. These images
are used in the main panel, the inset view and patient selection.

Use a centered, front-facing full-body pose with arms slightly away from the body
and little transparent padding. Body examination targets use the existing
200:450 reference frame; matching that layout keeps hands and other targets in
the expected positions. Face images share a 320:360 reference frame. Keep face
framing consistent across emotions to avoid jumps when images switch.

One image per directory is intended; if several are present the first filename
in alphabetical order is used. Add or replace files, then reload the page to
refresh the available image URLs. Body/face images are public patient portraits,
separate from diagnostic findings that require a recorded examination.

## Examination images

Put real findings in the matching patient/action directory, for example:

```text
patient_assets/
└── alex_morgan/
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
        └── blood_test/
```

The patient directory uses the persona ID from `backend/voice/patient.py`.
Left/right always means the patient's side. Supported images: PNG, JPG/JPEG,
WebP, GIF and AVIF. Any number of files can be placed directly in an action's
directory. Views are sorted by filename, so numeric prefixes control their order.
Nested directories, `.gitkeep`, SVG and other documents are ignored.

An empty/missing action directory means that action is unrelated to the illness;
after consent, attempting it displays the configured error instead of a finding.
No findings are supplied by default. Images are served only through recorded,
successful diagnostic events, and can be reopened after finishing a consultation.
Keep existing filenames available if historical findings should remain accessible.

`PATIENT_ASSETS_DIR` can override this root. Development uses the mounted backend
directory, so adding images requires no rebuild. Release images include the files
present at build time; alternatively mount this asset directory read-only.
