#!/usr/bin/env python3
"""Chromium native-messaging OCR bridge. Images are passed to Tesseract via stdin;
no screenshots or OCR corpus are written to disk."""
import base64, json, struct, subprocess, sys

def receive():
    raw = sys.stdin.buffer.read(4)
    if len(raw) != 4: return None
    size = struct.unpack("<I", raw)[0]
    return json.loads(sys.stdin.buffer.read(size).decode())

def send(value):
    data = json.dumps(value, separators=(",", ":")).encode()
    sys.stdout.buffer.write(struct.pack("<I", len(data)) + data); sys.stdout.buffer.flush()

def ocr(message):
    png = base64.b64decode(message["image"].split(",", 1)[1])
    viewport = message.get("viewport")
    if viewport and viewport.get("width", 0) > 0 and viewport.get("height", 0) > 0:
        # Chromium on this Wayland compositor can return the composed desktop
        # rather than the tab. Crop in-memory, so OCR and highlight positions
        # refer only to the browser viewport and no image is retained.
        crop = f"crop={viewport['width']}:{viewport['height']}:{viewport.get('x', 0)}:{viewport.get('y', 0)}"
        png = subprocess.run(
            ["ffmpeg", "-v", "error", "-i", "pipe:0", "-vf", crop,
             "-frames:v", "1", "-f", "image2pipe", "-vcodec", "png", "pipe:1"],
            input=png, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False
        ).stdout
        if not png: raise RuntimeError("could not crop browser viewport")
    run = subprocess.run(["tesseract", "stdin", "stdout", "tsv", "--psm", "11"], input=png,
                         stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, check=False)
    words = []
    for row in run.stdout.decode(errors="replace").splitlines()[1:]:
        fields = row.split("\t")
        if len(fields) != 12 or not fields[11].strip(): continue
        try:
            words.append({"text": fields[11], "x": int(fields[6]), "y": int(fields[7]),
                          "w": int(fields[8]), "h": int(fields[9]), "offset": message["offset"],
                          "dpr": message["dpr"]})
        except ValueError: pass
    return words

while True:
    request = receive()
    if request is None: break
    try: send({"id": request["id"], "words": ocr(request)})
    except Exception as exc: send({"id": request.get("id"), "error": str(exc)})
