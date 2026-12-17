"""Generate reported annual DPS series for the J-Quants market screen."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from dividends import BASE, pages, issuer_matches
import argparse
import json


def build(today, cache):
    directory = json.loads((BASE / 'src/listings.json').read_text(encoding='utf8'))
    codes = {code for rows in directory['groups'].values() for code, _ in rows if len(code) == 4}
    actuals, issuers = {}, {}
    # Ten increases require at least eleven annual observations. December
    # reporters may still be on the preceding fiscal year when this job runs.
    # The screener rejects fiscal years before 2016 with HTTP 400.
    first_year = max(2016, today.year - 11)
    for year in range(today.year, first_year - 1, -1):
        if year == today.year and today.month < 4:
            continue
        for row in pages(year, cache):
            code = row['symbol'].removesuffix('.T')
            if code not in codes or not issuer_matches(code, row):
                continue
            end, value = row['fiscalYearEnd'], row.get('dividendPerShare')
            if end > today.isoformat() or not isinstance(value, (int, float)) or not 0 <= value <= 100000:
                continue
            if issuers.setdefault(code, row['edinetCode']) != row['edinetCode']:
                continue
            actuals.setdefault(code, {})[end[:7]] = value
    data = {c: dict(sorted(periods.items())) for c, periods in sorted(actuals.items())
            if len(periods) > 1 and int(max(periods)[:4]) >= today.year - 2}
    if len(data) < 2200:
        raise ValueError('Annual history coverage check failed')
    source = json.loads((BASE / 'public/annual-dividends.json').read_text(encoding='utf8'))
    out = {'asOf': today.isoformat(), 'source': source['source'], 'credit': source['credit'], 'rows': data}
    (BASE / 'public/annual-history.json').write_text(
        json.dumps(out, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf8')
    print(today, len(data), 'annual series')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, help='Directory of pages from this import')
    args = parser.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    build(datetime.now(timezone(timedelta(hours=9))).date(), args.cache)
