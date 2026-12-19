"""Export the reviewed source snapshot. Run with Python 3.10+ from any directory."""
import argparse
import hashlib
from pathlib import Path
import re
import stat
import zipfile

ROOT = Path(__file__).resolve().parents[1]
MANIFEST = ROOT / "tools" / "source-allowlist.sha256"
FIXED = {
    "backend/package.json", "backend/package-lock.json", "backend/tsconfig.json",
    "backend/nest-cli.json", "backend/scripts/init-dev-db.ts", "backend/scripts/migrate.ts",
    "frontend/pubspec.yaml", "frontend/pubspec.lock", "frontend/analysis_options.yaml",
    "frontend/web/index.html", "frontend/web/manifest.json", "frontend/web/favicon.png",
    "frontend/web/icons/Icon-192.png", "frontend/web/icons/Icon-512.png",
    "frontend/web/icons/Icon-maskable-192.png", "frontend/web/icons/Icon-maskable-512.png",
}
SOURCE = re.compile(r"(?:backend/src/[A-Za-z0-9_./-]+\.ts|frontend/lib/[A-Za-z0-9_./-]+\.dart)")
PRIVATE = re.compile(r"(?i)(?:^|[./_-])(?:env|credentials?|secrets?|private|tokens?|local|backup|bak|sqlite3?|pem|jks|p12|keystore)(?:$|[./_-])")
SENSITIVE = re.compile(
    rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:gh[pousr]_|github_pat_|sk-proj-)[A-Za-z0-9_-]{20,}"
    rb"|AKIA[0-9A-Z]{16}|eyJ[\w-]{15,}\.[\w-]{10,}\.[\w-]{10,}"
    rb"|[a-z]+://[^/\s:@]+:[^/\s@]+@|SQLite format 3\x00"
    rb"|(?i:(?:password|api[_-]?key|access[_-]?token|jwt_secret|client_secret)[\"']?\s*[:=]\s*[\"'][^\s\"']{8,}[\"'])"
)


def reviewed_files():
    files = {}
    for line in MANIFEST.read_text(encoding="utf-8").splitlines():
        digest, name = line.split("  ", 1)
        parts = name.split("/")
        if (name not in FIXED and not SOURCE.fullmatch(name)) or (PRIVATE.search(name) and name != "backend/src/common/config/required-env.ts"):
            raise ValueError("Disallowed filename: " + name)
        if any(not p or p.startswith(".") for p in parts) or name.lower() in files:
            raise ValueError("Invalid or duplicate path: " + name)
        path = ROOT
        for part in parts:
            path /= part
            info = path.lstat()
            if path.is_symlink() or getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                raise ValueError("Link or junction refused: " + name)
        if not path.is_file() or path.resolve() != path:
            raise ValueError("Expected ordinary source file: " + name)
        data = path.read_bytes()
        if not name.endswith(".png"):
            data.decode("utf-8")
            data = data.replace(b"\r\n", b"\n")
        if hashlib.sha256(data).hexdigest() != digest or SENSITIVE.search(data):
            raise ValueError("Review content before export: " + name)
        files[name.lower()] = (name, data)
    if not FIXED.issubset({name for name, _ in files.values()}):
        raise ValueError("Incomplete source manifest")
    return sorted(files.values())


def export(destination):
    files = reviewed_files()
    if destination.suffix.lower() != ".zip":
        raise ValueError("Expected a new ZIP filename")
    with zipfile.ZipFile(destination, "x", compression=zipfile.ZIP_STORED) as archive:
        for name, data in files:
            entry = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
            entry.create_system = 3
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, data)
    print(f"Export verified against {len(files)} reviewed source entries.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    export(parser.parse_args().destination)

