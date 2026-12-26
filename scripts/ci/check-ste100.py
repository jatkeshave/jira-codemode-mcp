#!/usr/bin/env python3
import pathlib
import re
import sys

BANNED_RULES = [
    ("semicolon", re.compile(r";")),
    (
        "phrasal-verb",
        re.compile(
            r"\b(spin(?:ning|s)? up|spun up|reach(?:ing|es|ed)? out|div(?:e|es|ing|ed) into|kick(?:ing|s|ed)? off|circl(?:e|es|ing|ed) back|touch(?:ing|es|ed)? base)\b",
            re.I,
        ),
    ),
    (
        "marketing-adjective",
        re.compile(
            r"\b(seamless(?:ly)?|robust(?:ly)?|cutting-edge|effortless(?:ly)?|blazing[- ]fast|world-class|state-of-the-art|game-chang(?:ing|er))\b",
            re.I,
        ),
    ),
    (
        "nominalization",
        re.compile(
            r"\b(perform|performs|performed|conduct|conducts|conducted|carry out|carries out|carried out)\s+(?:a|an|the)\s+\w+(?:tion|sion|ment|ance|ence|ysis)\b",
            re.I,
        ),
    ),
]


def check_markdown_file(md_path: pathlib.Path) -> list[str]:
    lines = md_path.read_text(encoding="utf-8").splitlines()
    file_violations: list[str] = []
    idx = 0
    in_fence = False
    fence_char = ""
    fence_len = 0

    if lines and lines[0].strip() == "---":
        idx = 1
        while idx < len(lines) and lines[idx].strip() not in ("---", "..."):
            idx += 1
        if idx < len(lines):
            idx += 1

    while idx < len(lines):
        line_no = idx + 1
        raw_line = lines[idx]
        idx += 1
        trimmed = raw_line.strip()

        fence_match = re.match(r"^[ \t]*(`{3,}|~{3,})", raw_line)
        if fence_match:
            marker = fence_match.group(1)
            if not in_fence:
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
            elif marker[0] == fence_char and len(marker) >= fence_len and trimmed == marker:
                in_fence = False
            continue

        if in_fence or not trimmed or trimmed.startswith("#") or trimmed.startswith("|"):
            continue

        masked = re.sub(r"`[^`]*`", "CODE", trimmed)
        masked = re.sub(r"\]\([^)]*\)", "]", masked)
        for rule_name, pattern in BANNED_RULES:
            if pattern.search(masked):
                file_violations.append(f"{md_path}:{line_no}: {rule_name}: {trimmed}")
        sentence = re.sub(r"^\d+\.\s*|^[-*]\s*", "", masked)
        words = re.findall(r"[A-Za-z0-9_'-]+", sentence)
        if len(words) > 25:
            file_violations.append(
                f"{md_path}:{line_no}: exceeds 25 words ({len(words)}): {trimmed}"
            )

    return file_violations


def main() -> None:
    agents_path = pathlib.Path("AGENTS.md")
    if not agents_path.exists():
        sys.exit("AGENTS.md is missing")

    agents_text = agents_path.read_text(encoding="utf-8")
    if not any(line.startswith("# ") for line in agents_text.splitlines()):
        sys.exit("AGENTS.md must start with a top-level Markdown heading")

    target_files = [agents_path]
    skills_dir = pathlib.Path("skills")
    if skills_dir.exists():
        target_files.extend(sorted(skills_dir.rglob("*.md")))

    violations: list[str] = []
    for md_path in target_files:
        violations.extend(check_markdown_file(md_path))

    if violations:
        print("\n".join(violations), file=sys.stderr)
        sys.exit(1)

    print(f"ASD-STE100 check passed across {len(target_files)} Markdown file(s) (0 violations).")


if __name__ == "__main__":
    main()
