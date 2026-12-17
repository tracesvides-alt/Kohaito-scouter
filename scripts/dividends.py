"""Create a complete recent EDINET annual DPS reference via jfinance's public API."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import argparse
import json
import subprocess
import time

BASE = Path(__file__).resolve().parents[1]
URL = 'https://query1.jfnc.org/jf/v1/screener'


# Listed companies whose source data had a code but no segment.
# Match both identifiers to avoid assigning an unrelated company's figures.
NEW_LISTINGS = {'581A':'E41784','618A':'E42057','604A':'E41918','505A':'E41309','559A':'E40689',
                '607A':'E41973','584A':'E41753','598A':'E41917','634A':'E41715'}

def issuer_matches(code, row):
    expected = NEW_LISTINGS.get(code)
    return row['edinetCode'] == expected if expected else bool(row['marketSegment'])


def pages(year, cache):
    offset = 0
    seen = set()
    while True:
        path = cache / f'{year}-{offset}.json' if cache else None
        if path and path.exists():
            result = json.loads(path.read_text())
        else:
            body = {'query': {'operator': 'gte', 'operands': ['dividendPerShare', 0]},
                    'sortField': 'dividendPerShare', 'sortType': 'desc',
                    'size': 250, 'offset': offset, 'year': year, 'scope': 'standalone'}
            time.sleep(2.2)
            raw = subprocess.check_output(['curl', '-fsS', '--max-time', '50',
                                          '--retry', '2', '--retry-delay', '12',
                                          URL, '-H', 'Content-Type: application/json',
                                          '-d', json.dumps(body)])
            result = json.loads(raw)['finance']['result'][0]
            if path:
                path.write_text(json.dumps(result))
        if (result['start'] != offset or result['scope'] != 'standalone' or
                result['fiscalYear'] != year or len(result['quotes']) != result['count']):
            raise ValueError('Unexpected screener page')
        for row in result['quotes']:
            if row['edinetCode'] in seen:
                raise ValueError('Screener changed during pagination')
            seen.add(row['edinetCode'])
            yield row
        offset += result['count']
        if offset == result['total']:
            return
        if not result['count'] or offset > result['total']:
            raise ValueError('Incomplete download')


def build(today, cache):
    directory = json.loads((BASE / 'src/listings.json').read_text(encoding='utf8'))
    codes = {code for rows in directory['groups'].values() for code, _ in rows if len(code) == 4}
    data = {}
    for year in sorted({(today-timedelta(days=450)).year, (today-timedelta(days=90)).year, today.year}):
        if year == today.year and today.month < 4:
            continue
        for row in pages(year, cache):
            code = row['symbol'].removesuffix('.T')
            if code not in codes or not issuer_matches(code, row):
                continue
            period, value = row['fiscalYearEnd'], row.get('dividendPerShare')
            if not (today-timedelta(days=450)).isoformat() <= period <= today.isoformat():
                continue
            if not isinstance(value,(int,float)) or not 0 <= value <= 100000:
                continue
            if code not in data or period > data[code][0]:
                data[code] = [period, value]
    if len(data) < 2400:
        raise ValueError('Coverage check failed, keep previous file')
    # Keep only the reporting date and the unadjusted per-share value.
    result = {
        'asOf':today.isoformat(),
        'source':'出典：EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）、PDL1.0（https://www.digital.go.jp/resources/open_data/public_data_license_v1.0）',
        'credit':'EDINET閲覧（提出）サイト（https://disclosure2.edinet-fsa.go.jp/）をもとに jfinance 作成。高配当スカウターが銘柄ごとの年間配当実績を抽出・加工。',
        'rows':dict(sorted(data.items())),
    }
    out = BASE / 'public/annual-dividends.json'
    out.write_text(json.dumps(result, ensure_ascii=False, separators=(',', ':'))+'\n')
    print(today, len(data), 'records')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, help='Optional fresh directory, for resuming a same-day import')
    args = parser.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    build(datetime.now(timezone(timedelta(hours=9))).date(), args.cache)
