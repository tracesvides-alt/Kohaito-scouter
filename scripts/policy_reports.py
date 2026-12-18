"""Map JPX symbols to annual report links via the jfinance filings API. Never download report bodies."""
from calendar import monthrange
from datetime import datetime, timezone, timedelta
import argparse
import json
from pathlib import Path
import re
import subprocess
import time
from dividends import BASE, issuer_matches, NEW_LISTINGS


def read_page(month, end, offset, cache):
    path = cache / f'{month}-{offset}.json' if cache else None
    if path and path.exists():
        raw = path.read_bytes()
    else:
        time.sleep(2.2)
        url = (f'https://query1.jfnc.org/jf/v1/filings?start={month}-01&end={month}-{end:02d}'
               f'&types=120&size=1000&offset={offset}&lang=ja')
        raw = subprocess.check_output(['curl', '-fsS', '--max-time', '45', '--retry', '2',
                                       '--retry-delay', '15', url])
        if path:
            path.write_bytes(raw)
    page = json.loads(raw)['filings']
    if (page['start'] != month + '-01' or page['end'] != f'{month}-{end:02d}'
            or page['offset'] != offset or page['count'] != len(page['rows'])
            or not 0 <= page['count'] <= 1000 or not 0 <= page['total'] <= 20000):
        raise ValueError('Unexpected filing calendar')
    return page


def reports(today, cache):
    for back in range(17):
        year, i = divmod(today.year * 12 + today.month - 1 - back, 12)
        month = f'{year}-{i+1:02d}'
        last = monthrange(year, i + 1)[1] if back else today.day
        offset, seen, total = 0, set(), None
        while True:
            page = read_page(month, last, offset, cache)
            if total is None:
                total = page['total']
            if page['total'] != total:
                raise ValueError('Filing count changed during pagination')
            for row in page['rows']:
                if row['documentId'] in seen or row['docTypeCode'] != '120':
                    raise ValueError('Unstable filing pagination or unexpected document type')
                seen.add(row['documentId'])
                yield row
            offset += page['count']
            if offset == total:
                break
            if not page['count'] or offset > total:
                raise ValueError('Incomplete filing calendar')


def as_date(stamp):
    return datetime.fromtimestamp(stamp, timezone.utc).date()


def build(today, cache=None):
    directory = json.loads((BASE / 'src/listings.json').read_text())
    names = {code: name for sector, stocks in directory['groups'].items()
             if sector not in ('ETF・ETN', 'REIT・ファンド等', '出資証券')
             for code, name in stocks if len(code) == 4}
    out = BASE / 'public/policy-reports.json'
    previous = json.loads(out.read_text()) if out.exists() else {'rows': {}}
    if previous.get('asOf','') > today.isoformat():
        raise ValueError('Refusing an older filing calendar')
    data, ambiguous = {}, set()
    for row in reports(today, cache):
        symbol = row.get('symbol') or ''
        code = symbol.removesuffix('.T')
        if not symbol.endswith('.T') or code not in names or row.get('fundCode'):
            continue
        issuer, doc = row['edinetCode'], row['documentId']
        if not re.fullmatch('E[0-9]{5}', issuer) or not re.fullmatch('S[A-Z0-9]{7}', doc):
            raise ValueError('Bad report ID')
        if code in NEW_LISTINGS and not issuer_matches(code, row):
            continue
        end, filed = as_date(row['periodEnd']), as_date(row['filingDate'])
        if end > filed or filed > today:
            raise ValueError('Bad filing dates')
        item = [issuer, doc, end.isoformat(), filed.isoformat()]
        other = data.get(code)
        if other and other[0] != issuer:
            ambiguous.add(code)
        if not other or item[2:] > other[2:]:
            data[code] = item
    for code in ambiguous:
        data.pop(code, None)
    if len(data) < max(0.89 * len(names), 0.97 * len(previous['rows'])):
        raise ValueError('Filing coverage dropped. Keep previous index')
    values = {'asOf':today.isoformat(), 'directory':directory['asOf'],
              'rows': dict(sorted(data.items()))}
    out.write_text(json.dumps(values,separators=(',',':'))+'\n')
    print(today, len(data), 'annual filing links')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, help='Use only with a fresh same-day cache')
    args = parser.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    build(datetime.now(timezone(timedelta(hours=9))).date(), args.cache)
