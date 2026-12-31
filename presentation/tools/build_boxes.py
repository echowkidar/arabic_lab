"""public/ui/boxes.json (measured in the real app by the capture script) -> src/data/previews.json in 1920x1080 film units."""
import json; from pathlib import Path
R = Path(__file__).resolve().parents[1]; raw = json.load(open(R / "public/ui/boxes.json", encoding="utf8"))
# before a hand goes up the page has no alert strip (dash_en geometry); afterwards everything sits lower (dash_seq_23)
d = dict(raw["dash_en"]); up = raw["dash_seq_23"]
for i, j in ((7, 6), (18, 17)): d[f"preview{i:02}"] = [d[f"preview{i:02}"][0]] + d[f"preview{j:02}"][1:]
q = lambda b: [round(v * .75, 2) for v in b]     # the dashboard is captured 2560 wide
old = json.load(open(R / "src/data/previews.json", encoding="utf8"))
def g(shot, key, dflt): return raw.get(shot, {}).get(key) or dflt
out = {
    "card": [q(d[f"cabin{i:02}"]) for i in range(1, 26)], "preview": [q(d[f"preview{i:02}"]) for i in range(1, 26)], "speaker": 9, "raised": q(up["cabin07"]),
    "broadcast": g("broadcast", "onAir", old["broadcast"]),
    "monitor": {"screen": g("monitor", "screen", old["monitor"]["screen"]), "audio": g("monitor", "audio", old["monitor"]["audio"])},
    "call": {"stage": g("call", "stage", old["call"]["stage"])},
    "studio": {"ref": g("studio", "ref", old["studio"]["ref"]), "takes": [g("studio", f"take{i}", old["studio"]["takes"][0]) for i in (1, 2, 3)], "waves": g("studio", "waves", old["studio"]["waves"])},
    "grading": {"row": g("submissions", "row", old["grading"]["row"]), "panel": g("submissions", "panel", old["grading"]["panel"]), "marks": g("submissions", "marks", old["grading"]["marks"]), "remark": g("submissions", "remark", old["grading"]["remark"])},
    "login": {"consent": g("login", "consent", old["login"]["consent"]), "card": g("login", "card", old["login"]["card"])},
}
json.dump(out, open(R / "src/data/previews.json", "w"))
want = ["dash_seq_23", "broadcast", "monitor", "call", "studio", "submissions", "login"]; print("missing:", [w for w in want if w not in raw]); print({k: v for k, v in out.items() if k not in ("card", "preview")})
