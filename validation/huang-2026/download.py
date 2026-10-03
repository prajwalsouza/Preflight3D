"""Download the core benchmark, retaining publisher names and verifying SHA-256."""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent
API = "https://data.mendeley.com/public-api/datasets/8jxw5533py/"
DATASET_URL = "https://data.mendeley.com/datasets/8jxw5533py/2"
HEADERS = {
    "Accept": "application/vnd.mendeley-public-dataset.1+json",
    "User-Agent": "Mozilla/5.0",
    "Referer": DATASET_URL,
}
FOLDERS = {
    "data": "root",
    "cad": "e0298bc6-2fdf-4c2d-bb07-a8491f8298b8",
    "fem": "8e207c74-af4f-4894-821b-daf8828cecf2",
}
SELECTED_FEM = {"AR5_SOLID2.inp", "AR5_THINBEAM.inp"}


def main():
    inventory, files = {}, []
    for category, folder_id in FOLDERS.items():
        url = API + f"files?folder_id={folder_id}&version=2&$start=0&$limit=1000"
        response = requests.get(url, headers=HEADERS, timeout=45)
        response.raise_for_status()
        listing = response.json()
        inventory[category] = {"api_url": url, "files": listing}
        destination = ROOT / "source" / category
        destination.mkdir(parents=True, exist_ok=True)
        for item in listing:
            name = item["filename"]
            if category == "fem" and name not in SELECTED_FEM:
                continue
            if Path(name).name != name:
                raise ValueError(f"Unsafe filename: {name}")
            detail = item["content_details"]
            path = destination / name
            if not path.exists():
                response = requests.get(detail["download_url"], headers=HEADERS, timeout=60)
                response.raise_for_status()
                content = response.content
                if len(content) != detail["size"] or hashlib.sha256(content).hexdigest() != detail["sha256_hash"]:
                    raise ValueError(f"Download verification failed: {name}")
                path.write_bytes(content)
            content = path.read_bytes()
            sha256 = hashlib.sha256(content).hexdigest()
            verified = len(content) == detail["size"] and sha256 == detail["sha256_hash"]
            if not verified:
                raise ValueError(f"Existing file differs from publisher: {path}")
            files.append({
                "path": path.relative_to(ROOT).as_posix(), "file_id": item["id"],
                "bytes": len(content), "sha256": sha256, "publisher_sha256": detail["sha256_hash"],
                "download_url": detail["download_url"], "verified": verified,
            })
            print(f"Verified {category}/{name}: {len(content):,} bytes", flush=True)
    metadata = ROOT / "metadata"
    metadata.mkdir(exist_ok=True)
    (metadata / "publisher-file-inventory.json").write_text(json.dumps(inventory, indent=2), encoding="utf-8")
    manifest = {
        "downloaded_at_utc": datetime.now(timezone.utc).isoformat(),
        "title": "Experimental and numerical data from comparative analysis of candidate structural models for active camber morphing wings",
        "authors": ["Ke Huang", "Jiaying Zhang"],
        "dataset_doi": "10.17632/8jxw5533py.2", "dataset_version": 2,
        "dataset_url": DATASET_URL, "paper_doi": "10.1016/j.dib.2026.113015",
        "paper_url": "https://pmc.ncbi.nlm.nih.gov/articles/PMC13333362/",
        "dataset_license": "CC BY 4.0", "license_url": "https://creativecommons.org/licenses/by/4.0/",
        "scope": "All 7 source workbooks, source README, all 11 STEP models, and two AR5 Abaqus reference decks. Other FE decks and modal videos are not included.",
        "solver_validation_run": False, "files": files,
    }
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"TOTAL: {len(files)} originals, {sum(x['bytes'] for x in files):,} bytes; all hashes verified.")


if __name__ == "__main__":
    main()
