"""
Local OCR helper using Windows built-in WinRT OCR (Windows.Media.Ocr)
with Pillow image normalization.
"""

import json
import os
import shutil
import subprocess
import tempfile
from typing import Dict, List

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".bmp", ".tif", ".tiff"}
SUPPORTED_UPLOAD_EXTENSIONS = {".pdf"} | IMAGE_EXTENSIONS

_WIN_OCR_SCRIPT = os.path.join(os.path.dirname(__file__), "win_ocr.ps1")


def is_image_file(filename: str) -> bool:
    return os.path.splitext(filename.lower())[1] in IMAGE_EXTENSIONS


def is_supported_upload(filename: str) -> bool:
    return os.path.splitext(filename.lower())[1] in SUPPORTED_UPLOAD_EXTENSIONS


def _normalize_to_png(src_path: str, dest_path: str) -> bool:
    """Convert any Pillow-supported image to an RGB PNG suitable for Windows OCR."""
    try:
        from PIL import Image, ImageOps

        with Image.open(src_path) as img:
            img = ImageOps.exif_transpose(img)
            if img.mode not in ("RGB", "L"):
                img = img.convert("RGB")
            # Upscale very small images so OCR recognizes small text cleanly
            w, h = img.size
            if w > 0 and h > 0 and (w < 600 or h < 200):
                scale = max(2, min(4, 900 // max(w, 1)))
                img = img.resize((w * scale, h * scale), Image.Resampling.LANCZOS)
            img.save(dest_path, format="PNG")
        return True
    except Exception as e:
        print(f"[OCR] Failed to normalize image {src_path}: {e}")
        return False


def ocr_images_batch(image_paths: List[str]) -> Dict[str, str]:
    """Run Windows OCR over a list of image paths in a single subprocess call."""
    if not image_paths:
        return {}
    if not shutil.which("powershell.exe"):
        print("[OCR] Windows PowerShell OCR is unavailable on this OS.")
        return {p: "" for p in image_paths}

    tmp_dir = tempfile.mkdtemp(prefix="crag_ocr_")
    norm_to_orig: Dict[str, str] = {}
    manifest_paths: List[str] = []

    try:
        for idx, orig_path in enumerate(image_paths):
            abs_orig = os.path.abspath(orig_path)
            norm_path = os.path.join(tmp_dir, f"img_{idx}.png")
            if _normalize_to_png(abs_orig, norm_path):
                norm_to_orig[norm_path] = orig_path
                manifest_paths.append(norm_path)

        if not manifest_paths:
            return {p: "" for p in image_paths}

        manifest_file = os.path.join(tmp_dir, "manifest.json")
        output_file = os.path.join(tmp_dir, "ocr_output.json")
        with open(manifest_file, "w", encoding="utf-8") as f:
            json.dump(manifest_paths, f)

        proc = subprocess.run(
            [
                "powershell.exe",
                "-NoProfile",
                "-ExecutionPolicy",
                "Bypass",
                "-File",
                _WIN_OCR_SCRIPT,
                "-ManifestPath",
                manifest_file,
                "-OutputPath",
                output_file,
            ],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
        )

        if proc.returncode != 0:
            print(f"[OCR] PowerShell OCR error: {(proc.stderr or '').strip()}")
            return {p: "" for p in image_paths}

        if not os.path.exists(output_file):
            print("[OCR] OCR output file was not created.")
            return {p: "" for p in image_paths}

        with open(output_file, "r", encoding="utf-8") as f:
            raw_out = f.read().strip()
        parsed = json.loads(raw_out) if raw_out else {}

        output: Dict[str, str] = {p: "" for p in image_paths}
        for norm_path, text in parsed.items():
            orig_path = norm_to_orig.get(norm_path)
            if orig_path is not None:
                output[orig_path] = (text or "").strip()
        return output
    except Exception as e:
        print(f"[OCR] Batch OCR failed: {e}")
        return {p: "" for p in image_paths}
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def extract_text_from_image(image_path: str) -> str:
    """Extract text from a single image file via OCR."""
    results = ocr_images_batch([image_path])
    return results.get(image_path, "")
