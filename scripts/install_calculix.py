"""Install the official portable Windows CalculiX 2.23 bundle into ignored data/."""
import hashlib
from pathlib import Path
import sys
import urllib.request
import zipfile

URL = 'https://www.dhondt.de/calculix_2.23_4win.zip'
SHA256 = '87fc4e1721df37370ec67d0a244bb14f9bf804b0a95df49e2ae7369d30ec72e8'
DEST = Path(__file__).resolve().parents[1] / 'data/tools/calculix'


def main():
    if sys.platform != 'win32':
        raise SystemExit('Install CalculiX using your OS package manager and set CALCULIX_PATH to ccx.')
    DEST.mkdir(parents=True, exist_ok=True)
    archive = DEST / 'download.zip'
    if not archive.exists():
        print('Downloading official CalculiX 2.23 Windows bundle...')
        urllib.request.urlretrieve(URL, archive)
    if hashlib.sha256(archive.read_bytes()).hexdigest() != SHA256:
        raise SystemExit('Archive SHA256 mismatch. Installation stopped; inspect the download before retrying.')
    with zipfile.ZipFile(archive) as z:
        target = (DEST / 'package').resolve()
        for item in z.infolist():
            if not (target / item.filename).resolve().is_relative_to(target):
                raise SystemExit('Unsafe path in archive.')
        z.extractall(target)
    (DEST / 'SOURCE.txt').write_text(f'CalculiX 2.23, GPL-2.0\nBinary: {URL}\nSHA256: {SHA256}\n'
                                   'Source: https://www.dhondt.de/ccx_2.23.src.tar.bz2\n'
                                   'License: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html\n')
    print('Ready:', target / 'calculix_2.23_4win/ccx_static.exe')


if __name__ == '__main__':
    main()
