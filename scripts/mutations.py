"""Challenge the regression suite in isolated copies. Run from the project root."""
from pathlib import Path
from tempfile import TemporaryDirectory
import shutil
import subprocess

cases = [
    ("deadline", "e.eta <= shelters[e.j].closes", "e.eta < shelters[e.j].closes"),
    ("delay", "d.minutes[s.id] + delay", "d.minutes[s.id]"),
    ("priority", "priorities.indexOf(s.priority)", "2-priorities.indexOf(s.priority)"),
    ("fairness", "cost += slot.cost", "cost += 0"),
    ("inventory", "let left = stock,", "let left = 9999,"),
    ("availability", "batch.drivers.filter((d) => d.available)", "batch.drivers"),
    ("travel", "minutes > time", "minutes < time"),
    ("destination", "destinations[i] = j", "destinations[i] = 0"),
    ("trip count", "n >= count", "n <= count"),
]

target = Path("src/engine/allocate.ts")
original = target.read_text(encoding="utf-8")
with TemporaryDirectory(prefix="warmlink-") as temp:
    folder = Path(temp)
    for file in ["src/engine/model.ts", "src/scenarios.ts", "tests/allocate.test.ts", "package.json"]:
        (folder / file).parent.mkdir(parents=True, exist_ok=True)
        shutil.copy(file, folder / file)
    for name, before, after in [("control", "", "")] + cases:
        if before not in original:
            raise RuntimeError(f"Update the mutation for {name}. Source has changed.")
        (folder / target).write_text(original.replace(before, after), encoding="utf-8")
        result = subprocess.run(
            ["node", "--test", "--test-reporter=tap", "tests/allocate.test.ts"],
            cwd=folder, capture_output=True, text=True
        )
        failures = [text for text in result.stdout.splitlines() if text.startswith("not ok ")]
        expected = 0 if name == "control" else 1
        if (result.returncode != expected or bool(failures) != bool(expected)
                or any("tests/allocate.test.ts" in text for text in failures)):
            raise RuntimeError(f"{name} had unexpected results\n{result.stdout}\n{result.stderr}")
        print(name, "passed" if not failures else "detected by " + failures[0])
