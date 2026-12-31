"""25 cabin screens -> one 5x5 texture for the 3D lab; cast.jpg = the professor's broadcast slide."""
from pathlib import Path
from PIL import Image
C = Path(__file__).resolve().parents[1] / "public/cabins"
A = Image.new("RGB", (2560, 1440))
for i in range(25):
    A.paste(Image.open(C / f"{i+1:02}.jpg").convert("RGB").resize((512, 288), Image.LANCZOS), (i % 5 * 512, i // 5 * 288))
A.save(C / "atlas.jpg", quality=92)
