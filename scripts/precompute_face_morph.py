"""Build shared morph meshes from reviewed Mia landmark annotations (no ML runtime).

Run: python3 scripts/precompute_face_morph.py
Coordinates below are pixels in the crop (420, 210, 940, 730), not predictions.
When replacing portraits, review these annotations before regenerating sidecars.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path
import struct


# Mouth: corners, outer top/bottom, opening top/bottom; eyes: upper/lower lid.
# Brows are five points from the viewer's left to right for each eyebrow.
ANNOTATIONS = {
    "default": dict(mouth=[151, 371, 346, 367, 357, 427, 371, 404], eyes=[191, 216, 191, 216],
                    brows=[[81, 156], [112, 142], [148, 138], [182, 145], [205, 157], [282, 157], [309, 145], [344, 139], [379, 143], [410, 157]]),
    "happy": dict(mouth=[143, 356, 347, 356, 342, 411, 366, 390], eyes=[190, 207, 190, 207],
                  brows=[[80, 153], [112, 139], [148, 135], [181, 140], [205, 153], [281, 153], [310, 140], [345, 135], [380, 141], [410, 155]]),
    "angry": dict(mouth=[181, 400, 325, 399, 378, 424, 399, 402], eyes=[196, 219, 195, 217],
                  brows=[[82, 170], [112, 165], [146, 169], [181, 183], [206, 190], [283, 189], [312, 178], [345, 167], [379, 164], [410, 170]]),
    "disappointed": dict(mouth=[166, 390, 324, 389, 374, 411, 389, 392], eyes=[192, 215, 192, 215],
                         brows=[[81, 154], [112, 139], [147, 132], [182, 134], [205, 145], [282, 144], [310, 133], [345, 133], [379, 142], [410, 156]]),
    "fearful": dict(mouth=[176, 392, 326, 393, 355, 427, 376, 402], eyes=[170, 209, 170, 209],
                    brows=[[82, 147], [112, 138], [148, 124], [181, 118], [205, 127], [282, 127], [309, 118], [345, 126], [379, 137], [410, 149]]),
    "hopeful": dict(mouth=[163, 368, 338, 367, 357, 405, 379, 382], eyes=[188, 211, 188, 211],
                    brows=[[81, 151], [112, 137], [148, 134], [182, 140], [205, 152], [282, 152], [309, 140], [345, 134], [379, 139], [410, 153]]),
    "nervous": dict(mouth=[169, 385, 324, 378, 369, 413, 387, 390], eyes=[185, 211, 185, 211],
                    brows=[[81, 152], [112, 142], [148, 133], [182, 126], [205, 136], [282, 137], [309, 128], [345, 133], [379, 142], [410, 155]]),
    "pain": dict(mouth=[177, 383, 323, 384, 359, 409, 383, 386], eyes=[201, 205, 201, 205],
                 brows=[[81, 155], [112, 150], [148, 150], [182, 161], [205, 174], [282, 174], [310, 160], [345, 150], [379, 150], [410, 158]]),
    "sad": dict(mouth=[171, 391, 327, 391, 372, 417, 391, 394], eyes=[196, 220, 196, 220],
                brows=[[81, 154], [112, 146], [148, 132], [182, 124], [205, 136], [282, 136], [310, 124], [345, 133], [379, 146], [410, 158]]),
    "skeptical": dict(mouth=[173, 388, 332, 373, 367, 414, 384, 387], eyes=[194, 215, 185, 212],
                      brows=[[81, 158], [112, 150], [148, 151], [182, 158], [205, 170], [282, 143], [310, 126], [345, 119], [379, 130], [410, 148]]),
    "surprised": dict(mouth=[183, 386, 326, 383, 351, 450, 371, 421], eyes=[164, 209, 164, 209],
                      brows=[[81, 134], [112, 117], [148, 108], [182, 111], [205, 127], [282, 127], [310, 111], [345, 108], [379, 119], [410, 136]]),
}

# Reviewed upper/lower eyeglass rims. Generated expressions move them slightly;
# matching both rims prevents doubled frames while the brows/eyelids morph.
GLASSES = {
    "default": (158, 287), "happy": (158, 287), "angry": (176, 301),
    "disappointed": (158, 287), "fearful": (157, 285), "hopeful": (157, 287),
    "nervous": (157, 286), "pain": (158, 287), "sad": (161, 291),
    "skeptical": (162, 289), "surprised": (145, 278),
}
for _name, _annotation in ANNOTATIONS.items():
    _annotation["glasses"] = GLASSES[_name]

# Reviewed open speech images: corners, lip extremes and inner opening in crop pixels.
SPEECH_MOUTHS = {
    "default": [155, 373, 340, 373, 350, 466, 376, 441],
    "happy": [143, 359, 347, 359, 343, 460, 365, 434],
    "angry": [180, 411, 322, 411, 377, 470, 399, 449],
    "sad": [177, 408, 323, 408, 376, 452, 398, 433],
    "fearful": [177, 398, 326, 398, 355, 458, 378, 433],
    "skeptical": [177, 407, 326, 397, 370, 452, 391, 430],
    "hopeful": [165, 380, 331, 380, 362, 443, 382, 421],
    "pain": [177, 393, 325, 393, 355, 450, 377, 429],
    "nervous": [176, 390, 326, 386, 365, 443, 386, 424],
    "surprised": [176, 390, 325, 390, 353, 465, 374, 442],
    "disappointed": [178, 403, 323, 403, 366, 446, 390, 427],
}


def landmarks(annotation):
    names, points = [], []

    def add(name, x, y):
        names.append(name)
        points.append([round(x, 3), round(y, 3)])

    # Fixed outer anchors keep hair, clothing and the feather boundary still.
    for yi, y in enumerate([0, 150, 300, 450, 600, 760, 950, 1199]):
        for xi, x in enumerate([0, 330, 415, 950, 1030, 1312]):
            add(f"boundary-{yi}-{xi}", x, y)
    for i, (x, y) in enumerate([(500, 210), (590, 175), (680, 170), (780, 175), (860, 215),
                                (480, 310), (900, 310), (470, 470), (910, 470),
                                (500, 610), (880, 610), (550, 700), (810, 704), (680, 748)]):
        add(f"face-boundary-{i}", x, y)
    # Eyeglass rims are a separate contour around each eye, below the brows.
    top, bottom = annotation["glasses"]
    for lens, (left, right) in enumerate([(64, 219), (272, 424)]):
        for i in range(12):
            angle = math.pi * 2 * i / 12
            add(f"glasses-{lens}-{i}", 420 + (left + right) / 2 + (right - left) / 2 * math.cos(angle),
                210 + (top + bottom) / 2 + (bottom - top) / 2 * math.sin(angle))
    for i, (x, y) in enumerate(annotation["brows"]):
        add(f"brow-{i}", x + 420, y + 210)
    for eye, (left, right) in enumerate([(104, 204), (291, 388)]):
        top, bottom = annotation["eyes"][eye * 2:eye * 2 + 2]
        center = (left + right) / 2
        middle = (top + bottom) / 2
        for i in range(8):
            angle = math.pi * 2 * i / 8
            add(f"eye-{eye}-{i}", 420 + center + (right - left) / 2 * math.cos(angle),
                210 + middle + (bottom - top) / 2 * math.sin(angle))
    for i, (x, y) in enumerate([(202, 314),
                                (226, 327), (245, 320), (265, 327), (287, 314)]):
        add(f"nose-{i}", x + 420, y + 210)
    add("philtrum", 665, annotation["mouth"][4] + 210 - 14)
    left, ly, right, ry, top, bottom, gap_top, gap_bottom = annotation["mouth"]
    center = (left + right) / 2
    for ring in ("outer", "inner"):
        for i in range(12):
            angle = math.pi * 2 * i / 12
            c, s = math.cos(angle), math.sin(angle)
            edge_y = ly + (ry - ly) * (c + 1) / 2
            # Inner corners inset to preserve valid triangles even with closed lips.
            inset = 0 if ring == "outer" else 6
            x = center + ((right - left) / 2 - inset) * c
            mid = (ly + ry) / 2
            extreme = (bottom if s >= 0 else top) if ring == "outer" else (gap_bottom if s >= 0 else gap_top)
            y = edge_y * (1 - abs(s)) + extreme * abs(s)
            add(f"mouth-{ring}-{i}", x + 420, y + 210)
    add("chin", 665, 713)
    return names, points


def area(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def speech_landmarks(name):
    names, points = landmarks(dict(ANNOTATIONS[name], mouth=SPEECH_MOUTHS[name]))
    jaw = 6 if name == "surprised" else 18 if name in ("default", "happy") else 14
    face_deltas = {"chin": (0, jaw), "face-boundary-9": (-2, 3),
                   "face-boundary-10": (2, 3), "face-boundary-11": (-2, jaw * 4 / 7),
                   "face-boundary-12": (2, jaw * 4 / 7), "face-boundary-13": (0, jaw * 6 / 7)}
    for feature, (dx, dy) in face_deltas.items():
        index = names.index(feature)
        points[index] = [points[index][0] + dx, points[index][1] + dy]
    return names, points


def triangulate(points):
    """Deterministic Bowyer-Watson triangulation, computed once for the shared mesh."""
    n = len(points)
    pts = points + [[-10000, -10000], [10000, -10000], [0, 10000]]
    triangles = [(n, n + 1, n + 2)]
    for i, p in enumerate(points):
        bad = []
        for tri in triangles:
            a, b, c = [[pts[j][0] - p[0], pts[j][1] - p[1]] for j in tri]
            det = ((a[0] * a[0] + a[1] * a[1]) * (b[0] * c[1] - c[0] * b[1])
                   - (b[0] * b[0] + b[1] * b[1]) * (a[0] * c[1] - c[0] * a[1])
                   + (c[0] * c[0] + c[1] * c[1]) * (a[0] * b[1] - b[0] * a[1]))
            if det > 1e-6:
                bad.append(tri)
        edges = {}
        for a, b, c in bad:
            for edge in [(a, b), (b, c), (c, a)]:
                key = tuple(sorted(edge))
                edges[key] = edges.get(key, 0) + 1
        triangles = [t for t in triangles if t not in bad]
        for (a, b), count in edges.items():
            if count == 1:
                tri = (a, b, i) if area(pts[a], pts[b], p) > 0 else (b, a, i)
                triangles.append(tri)
    return [list(t) for t in triangles if max(t) < n]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--face-dir", type=Path, default=Path("backend/patient_assets/mia-wagner/appearance/face"))
    args = parser.parse_args()
    meshes = {name: landmarks(a) for name, a in ANNOTATIONS.items()}
    count = len(meshes["default"][1])
    average = [[sum(p[1][i][axis] for p in meshes.values()) / len(meshes) for axis in (0, 1)] for i in range(count)]
    triangles = triangulate(average)
    # A shared topology must remain valid in every expression, including closed lips.
    for name, (_, points) in meshes.items():
        invalid = [t for t in triangles if area(*(points[i] for i in t)) <= 0]
        if invalid:
            raise ValueError(f"Review {name}: {len(invalid)} folded triangles: {invalid}")
    for name, (names, points) in meshes.items():
        folder = args.face_dir / name
        images = sorted((p for p in folder.iterdir() if p.suffix.lower() == ".png"), key=lambda p: p.name.casefold())
        if not images:
            continue
        image = images[0]
        data = image.read_bytes()
        if data[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">II", data[16:24]) != (1312, 1199):
            raise ValueError(f"Annotations require the reviewed 1312x1199 PNG: {image}")
        metadata = dict(version=1, topology="mia-reviewed-v1", width=1312, height=1199,
                        image=image.name, sha256=hashlib.sha256(data).hexdigest(),
                        annotation="manually reviewed pixel landmarks", names=names,
                        points=[[round(x / 1312, 7), round(y / 1199, 7)] for x, y in points], triangles=triangles,
                        mask={"path": "M510 210C560 165 780 160 853 215C892 260 912 345 904 430C913 520 875 652 810 704C748 755 617 755 550 700C477 641 447 529 451 440C450 344 470 258 510 210Z", "feather": 10})
        output = image.with_suffix(image.suffix + ".morph.json")
        output.write_text(json.dumps(metadata, separators=(",", ":")) + "\n")
        print(f"{output}: {count} landmarks, {len(triangles)} triangles")

    # Original AI speech variant, including natural cheek/jaw movement. A final
    # face-shaped mask in the renderer keeps all surrounding hair/clothing fixed.
    for name in SPEECH_MOUTHS:
        opened = args.face_dir / name / "mouth/open.png"
        if not opened.is_file():
            continue
        closed = json.loads((args.face_dir / name / "face.png.morph.json").read_text())
        names, points = speech_landmarks(name)
        if any(area(*(points[i] for i in t)) <= 0 for t in triangles):
            raise ValueError(f"Review {name}/open mouth mesh")
        raw = opened.read_bytes()
        if raw[:8] != b"\x89PNG\r\n\x1a\n" or struct.unpack(">II", raw[16:24]) != (1312, 1199):
            raise ValueError("Speech annotations require the reviewed 1312x1199 PNG")
        closed.update(image=opened.name, sha256=hashlib.sha256(raw).hexdigest(), names=names,
                      points=[[round(x / 1312, 7), round(y / 1199, 7)] for x, y in points],
                      speechScope="face")
        output = opened.with_suffix(".png.morph.json")
        output.write_text(json.dumps(closed, separators=(",", ":")) + "\n")
        print(f"{output}: full-face speech state with fixed outer mask")


if __name__ == "__main__":
    main()
