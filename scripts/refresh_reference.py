"""Rebuild public reference files in a clean Actions checkout. Never handle private prices here."""
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from dividends import BASE

PAGE = 'https://www.jpx.co.jp/markets/statistics-equities/misc/01.html'


def fetch(url):
    return subprocess.check_output(['curl', '--proto', '=https', '--max-time', '80', '-fsSL',
                                    '--retry', '2', '--retry-delay', '8', url])


def download_list():
    page = fetch(PAGE).decode('utf8')
    ref = re.search(r'href=["\x27]([^"\x27]+/data_j\.xlsx)["\x27]', page)
    if not ref:
        raise ValueError('JPX file not found')
    url = urljoin(PAGE, ref[1])
    if urlsplit(url).netloc != 'www.jpx.co.jp':
        raise ValueError('Unexpected source')
    return fetch(url)


def run(script, *args):
    subprocess.run([sys.executable, '-B', str(BASE / 'scripts' / script), *args], check=True)


def refresh():
    with tempfile.TemporaryDirectory() as work:
        sheet = Path(work) / 'jpx.xlsx'
        sheet.write_bytes(download_list())
        master = BASE / 'src/listings.json'
        old = json.loads(master.read_text())['asOf']
        run('listings.py', str(sheet))
        if json.loads(master.read_text())['asOf'] < old:
            raise ValueError('JPX master older than the last successful refresh')
        run('policy_reports.py')
        for file, cache in [('fundamentals.py', 'results'), ('dividends.py', 'actuals'), ('history.py', 'actuals')]:
            run(file, '--cache', str(Path(work) / cache))


if __name__ == '__main__':
    refresh()
