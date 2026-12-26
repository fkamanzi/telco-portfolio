#!/usr/bin/env python3
"""Offline checks on a checkout of the `site` branch. Reads only; changes nothing.

  python3 -I check_site.py PATH_TO_SITE_CHECKOUT

Exit code 0 when every check passes, 1 when one fails.
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
from html import unescape
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

HOST = "saano-io.pages.dev"
BASE = f"https://{HOST}/"
SCRIPT = re.compile(r"<script\b([^>]*)>(.*?)</script>", re.S | re.I)
# Ways a page could send data out. The tools promise that the visitor's file stays in the browser.
# One call is known: the trial-code check, which sends a hash of the code, the tool and a time, never the file.
KNOWN = 'fetch(CFG.api.replace(/\\/+$/,"")+"/v1/event"'
SENDS = re.compile(r"\bfetch\s*\(|XMLHttpRequest|sendBeacon|new\s+WebSocket|new\s+EventSource|importScripts\s*\(")
SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}"
                    r"|\bgithub_pat_[A-Za-z0-9_]{30,}|\bAKIA[0-9A-Z]{16}\b|\bxox[abprs]-[A-Za-z0-9-]{10,}")


def main():
    if len(sys.argv) != 2 or not (Path(sys.argv[1]) / "sitemap.xml").is_file():
        sys.exit("Give the path of a checkout of the `site` branch (it holds sitemap.xml).")
    root = Path(sys.argv[1]).resolve()
    files = [p for p in root.rglob("*") if p.is_file() and ".git" not in p.relative_to(root).parts]
    pages = {p.relative_to(root).as_posix(): p.read_text(encoding="utf-8") for p in files if p.suffix == ".html"}
    rules = [line.split() for line in (root / "_redirects").read_text(encoding="utf-8").splitlines()
             if line.strip() and not line.startswith("#")]
    short = {r[0] for r in rules}
    routes = {"/" + p.relative_to(root / "functions").with_suffix("").as_posix()
              for p in (root / "functions").rglob("*.js")} if (root / "functions").is_dir() else set()
    failed = 0

    def exists(path):
        path = unquote(path)
        target = root / path.lstrip("/")
        return path in short or path in routes or target.is_file() or (target / "index.html").is_file()

    def report(name, count, problems):
        nonlocal failed
        problems = sorted(set(problems))
        failed += bool(problems)
        print(f"{'FAIL' if problems else 'ok  '} {name}: {count} checked, {len(problems)} wrong")
        for item in problems[:15]:
            print("      ", item)
        if len(problems) > 15:
            print("       and", len(problems) - 15, "more")

    count, wrong = 0, []
    for rel, text in pages.items():
        markup = SCRIPT.sub("", text)
        for url in re.findall(r'(?:href|src|poster|data-src)=["\']([^"\'<>]+)["\']', markup):
            url = unescape(url).strip()
            if re.match(r"(?!https?:)[a-z][a-z0-9+.-]*:", url, re.I) or "${" in url:
                continue
            part = urlsplit(urljoin(BASE + rel, url))
            if part.netloc == HOST:
                count += 1
                if not exists(part.path):
                    wrong.append(f"{rel} -> {url}")
    report("internal links", count, wrong)

    report("short addresses", len(rules), [" ".join(r) for r in rules
           if len(r) < 2 or not (r[1].startswith("http") or exists(urlsplit(r[1]).path))])

    listed = re.findall(r"<loc>([^<]+)</loc>", (root / "sitemap.xml").read_text(encoding="utf-8"))
    report("sitemap", len(listed), [u for u in listed if not u.startswith(BASE) or not exists(urlsplit(u).path)])

    count, wrong = 0, []
    for rel, text in pages.items():
        for body in re.findall(r"<script[^>]*ld\+json[^>]*>(.*?)</script>", text, re.S):
            count += 1
            try:
                json.loads(body)
            except ValueError as error:
                wrong.append(f"{rel}: {error}")
    report("structured data", count, wrong)

    wrong = []
    for url in listed:
        rel = urlsplit(url).path.lstrip("/")
        rel = rel + "index.html" if rel == "" or rel.endswith("/") else rel
        text = pages.get(rel)
        if text is None:
            continue
        if not re.search(r"<title>[^<]{5,}</title>", text):
            wrong.append(f"{rel}: no title")
        if not re.search(r'<meta name="description" content="[^"]{20,}', text):
            wrong.append(f"{rel}: no description")
        found = re.search(r'<link rel="canonical" href="([^"]+)"', text)
        if found and found[1] != url and found[1] not in listed:  # a page may name another listed page as the main one
            wrong.append(f"{rel}: canonical is {found[1]}")
    report("title, description and canonical of listed pages", len(listed), wrong)

    tools = {rel: text for rel, text in pages.items() if rel.startswith("tools/")}
    wrong = [f"{rel}: {hit.group(0).strip()}" for rel, text in tools.items()
             for _, body in SCRIPT.findall(text) for hit in SENDS.finditer(body.replace(KNOWN, ""))]
    code = [p for p in files if p.suffix == ".js" and p.relative_to(root).parts[0] == "tools"]  # the shared kit and each tool.js
    wrong += [f"{p.relative_to(root).as_posix()}: {hit.group(0).strip()}" for p in code for hit in SENDS.finditer(p.read_text(encoding="utf-8"))]
    report("tool pages and their scripts that could send data out", len(tools) + len(code), wrong)

    wrong, texts = [], 0
    for p in files:
        if p.suffix.lower() in {".html", ".js", ".json", ".txt", ".md", ".toml", ".xml", ".yml", ".csv", ""}:
            texts += 1
            if SECRET.search(p.read_text(encoding="utf-8", errors="ignore")):
                wrong.append(p.relative_to(root).as_posix())
    report("files that look like they hold a key", texts, wrong)

    # Every page opens dark unless the visitor chose light. Pages that only forward to another page have no theme.
    themed = {rel: text for rel, text in pages.items() if "saano_theme" in text}
    wrong = [rel for rel, text in themed.items() if '<html lang="en" data-theme="dark">' not in text[:300]
             or 'if(localStorage.getItem("saano_theme")==="light")t="light"' not in text]
    wrong += [rel for rel, text in pages.items() if rel not in themed and "data-theme" in text]
    report("pages that open in the dark theme", len(themed), wrong)

    node = shutil.which("node")
    if not node:
        print("skip JavaScript syntax: Node.js is not installed, so this was NOT checked")
    else:
        count, wrong = 0, []
        with tempfile.TemporaryDirectory() as temp:
            for rel, text in pages.items():
                for number, (attrs, body) in enumerate(SCRIPT.findall(text)):
                    kind = re.search(r'type=["\']([^"\']+)', attrs)
                    kind = kind[1].lower() if kind else ""
                    if not body.strip() or " src=" in attrs or kind not in ("", "module", "text/javascript"):
                        continue
                    count += 1
                    name = Path(temp) / f"s{count}{'.mjs' if kind == 'module' else '.cjs'}"
                    name.write_text(body, encoding="utf-8")
                    if subprocess.run([node, "--check", name], capture_output=True).returncode:
                        wrong.append(f"{rel}: script {number + 1}")
            for p in files:
                if p.suffix == ".js":
                    count += 1
                    module = "functions" in p.relative_to(root).parts
                    name = Path(temp) / f"f{count}{'.mjs' if module else '.cjs'}"
                    name.write_bytes(p.read_bytes())
                    if subprocess.run([node, "--check", name], capture_output=True).returncode:
                        wrong.append(p.relative_to(root).as_posix())
        report("JavaScript syntax", count, wrong)

    print("\nRESULT:", "FAILED" if failed else "PASSED", f"({len(pages)} pages, {failed} checks failed)")
    print("Still to do by hand: open the changed page in a browser, run the tool's sample, look at phone width.")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
