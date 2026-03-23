#!/usr/bin/env python3
"""Convert JPEG frames to ASCII art, matching asciiart.eu settings:
- 100 characters wide
- Invert colors 100%
- Normal ASCII gradient
"""

import os
import sys
import glob
from PIL import Image

# "Normal" gradient from asciiart.eu (dark to light)
ASCII_CHARS = "@%#*+=-:. "

def image_to_ascii(image_path, width=100, invert=True):
    """Convert an image to ASCII art string."""
    img = Image.open(image_path)

    # Calculate height to maintain aspect ratio
    # ASCII characters are roughly 2x taller than wide
    aspect_ratio = img.height / img.width
    height = int(width * aspect_ratio * 0.55)

    # Resize
    img = img.resize((width, height))

    # Convert to grayscale
    img = img.convert('L')

    # Invert if needed (white becomes black, etc.)
    if invert:
        from PIL import ImageOps
        img = ImageOps.invert(img)

    # Map pixels to ASCII characters
    pixels = list(img.getdata())
    ascii_str = ""
    for i, pixel in enumerate(pixels):
        # Map 0-255 to index in ASCII_CHARS
        char_index = pixel * (len(ASCII_CHARS) - 1) // 255
        ascii_str += ASCII_CHARS[char_index]
        if (i + 1) % width == 0:
            ascii_str += "\n"

    return ascii_str.rstrip("\n")


def convert_folder(input_dir, output_dir, width=100):
    """Convert all JPEG frames in input_dir to ASCII .txt files in output_dir."""
    os.makedirs(output_dir, exist_ok=True)

    # Get all jpeg files sorted
    files = sorted(glob.glob(os.path.join(input_dir, "*.jpeg")))
    if not files:
        files = sorted(glob.glob(os.path.join(input_dir, "*.jpg")))

    print(f"Found {len(files)} frames in {input_dir}")

    for i, filepath in enumerate(files, 1):
        ascii_art = image_to_ascii(filepath, width=width, invert=True)
        out_path = os.path.join(output_dir, f"{i}.txt")
        with open(out_path, 'w') as f:
            f.write(ascii_art)
        print(f"  [{i}/{len(files)}] {os.path.basename(filepath)} -> {i}.txt")

    print(f"Done: {len(files)} files written to {output_dir}")
    return len(files)


if __name__ == "__main__":
    input_dir = sys.argv[1]
    output_dir = sys.argv[2]
    width = int(sys.argv[3]) if len(sys.argv) > 3 else 100
    convert_folder(input_dir, output_dir, width)
