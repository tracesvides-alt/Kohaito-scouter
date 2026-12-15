"""Build a compact annual results file for the offline stock ranking from EDINET via jfinance."""
import argparse
from datetime import datetime, timedelta, timezone
import json
import math
from pathlib import Path
import subprocess
import time
from dividends import BASE, URL

# Listed companies whose source data had a code but no segment.
# Match both identifiers to avoid assigning an unrelated company's figures.
NEW_LISTINGS = {'581A':'E41784','618A':'E42057','604A':'E41918','505A':'E41309','559A':'E40689',
                '607A':'E41973','584A':'E41753','598A':'E41917','634A':'E41715'}
FIELDS = ['totalAssets', 'eps', 'roe', 'equityRatio', 'netIncome', 'per', 'payoutRatio', 'dividendPerShare']


def pages(scope, year, cache):
    start, seen = 0, set()
    while True:
        path = cache / f'{scope}-{year}-{start}.json' if cache else None
        if path and path.exists():
            page = json.loads(path.read_text())
        else:
            query = {'operator': 'or', 'operands': [
                {'operator': 'gte', 'operands': [field, -10**15]} for field in FIELDS]}
            body = {'scope': scope, 'year': year, 'query': query, 'sortField': 'totalAssets',
                    'sortType': 'desc', 'size': 250, 'offset': start}
            time.sleep(2.5)
            raw = subprocess.check_output(['curl', '--max-time', '50', '--retry', '2', '--retry-delay',
                                           '15', '-fsS', URL, '-H', 'Content-Type: application/json',
                                           '-d', json.dumps(body)])
            page = json.loads(raw)['finance']['result'][0]
            if path:
                path.write_text(json.dumps(page))
        if (len(page['quotes']) != page['count'] or page['start'] != start or
                page['fiscalYear'] != year or page['scope'] != scope):
            raise ValueError('Unexpected fiscal year, scope or page')
        for row in page['quotes']:
            if row['edinetCode'] in seen:
                raise ValueError('Repeated company in screener')
            seen.add(row['edinetCode'])
            yield row
        start += page['count']
        if start == page['total']:
            break
        if not page['count'] or start > page['total']:
            raise ValueError('Incomplete screener results')


def percent(value):
    return round(value * 100, 3) if value is not None and math.isfinite(value) else None


def growth(now, before):
    if now is not None and before is not None and before > 0:
        return percent(now / before - 1)


def report(series):
    period = max(series)
    key = str(int(period[:4]) - 1) + period[4:7]
    current = series[period]
    scope = 'consolidated' if 'consolidated' in current else 'standalone'
    row = current[scope]
    previous = next((r[scope] for d, r in series.items() if d.startswith(key) and scope in r), {})
    if (row['edinetCode'] != previous.get('edinetCode') or
            row['accountingStandard'] != previous.get('accountingStandard')):
        previous = {}
    eps = row.get('eps')
    eps_growth = growth(eps, previous.get('eps'))
    profit_growth = growth(row.get('netIncome'), previous.get('netIncome'))
    # Skip EPS growth across a large change in the implied share count.
    if eps_growth is not None and profit_growth is not None and eps_growth > -100:
        if not 0.75 <= (100 + profit_growth) / (100 + eps_growth) <= 1.33:
            eps_growth = None
    single = current.get('standalone', {})
    dps = single.get('dividendPerShare') if single.get('edinetCode') == row['edinetCode'] else None
    if dps is not None and not 0 <= dps <= 100000:
        dps = None
    payout = percent(dps / eps) if dps is not None and dps > 0 and eps and eps > 0 else None
    pe = row.get('per')
    return [period, int(scope == 'consolidated'), eps, eps_growth, profit_growth,
            percent(row.get('roe')), percent(row.get('equityRatio')),
            pe if pe and pe > 0 else None, dps, payout]


def yield_inputs(series):
    # Use two figures from the same parent-only statement. The reported payout
    # can reflect split adjustments which the displayed unadjusted DPS lacks.
    current = series[max(series)]
    single = current.get('standalone')
    if not single or single['edinetCode'] != current.get('consolidated', single)['edinetCode']:
        return None
    ratio, per, eps = (single.get(field) for field in ('payoutRatio', 'per', 'eps'))
    amount = single.get('dividendPerShare')
    if not all(isinstance(v, (int, float)) and math.isfinite(v) and v > 0
               for v in (per, eps, ratio, amount)):
        return None
    # Flag incompatible per-share units. Never use those historical yen amounts with a recent quote.
    mismatch = abs(amount - eps * ratio) > max(1, amount * .05)
    return [percent(ratio), per, int(mismatch)]


def build(today, cache):
    directory = json.loads((BASE / 'src/listings.json').read_text(encoding='utf8'))
    codes = {c for sector, rows in directory['groups'].items()
             if sector not in ('ETF・ETN', 'REIT・ファンド等', '出資証券')
             for c, _ in rows if len(c) == 4}
    companies = {}
    earliest = (today - timedelta(days=550)).isoformat()
    for year in range(today.year - 2, today.year + 1):
        if year == today.year and today.month < 4:
            continue
        for scope in ('standalone', 'consolidated'):
            for row in pages(scope, year, cache):
                code = row['symbol'].removesuffix('.T')
                period = row['fiscalYearEnd']
                if code not in codes or period > today.isoformat():
                    continue
                if not row['marketSegment'] and NEW_LISTINGS.get(code) != row['edinetCode']:
                    continue
                companies.setdefault(code, {}).setdefault(period, {})[scope] = row
    reports = {c: report(s) for c, s in sorted(companies.items()) if max(s) >= earliest}
    if len(reports) < 3300:
        raise ValueError('Unexpectedly low coverage')
    inputs = {c: value for c in reports if (value := yield_inputs(companies[c]))}
    if len(inputs) < 2200:
        raise ValueError('Too few usable dividend ratios')
    source = json.loads((BASE / 'public/annual-dividends.json').read_text(encoding='utf8'))['source']
    result = {'asOf': today.isoformat(), 'source': source,
              'credit': 'EDINET閲覧（提出）サイトをもとに jfinance 作成。高配当スカウターが年次決算を抽出し、成長率・配当性向を計算。',
              'columns': ['end', 'consolidated', 'eps', 'epsGrowth', 'profitGrowth', 'roe',
                          'equity', 'per', 'dps', 'payout'], 'rows': reports,
              'yieldColumns': ['standalonePayoutPct', 'standalonePer', 'checkDpsUnits'],
              'yieldInputs': inputs}
    (BASE / 'public/fundamentals.json').write_text(
        json.dumps(result, ensure_ascii=False, separators=(',', ':'), allow_nan=False) + '\n', encoding='utf8')
    print(today, len(reports), 'company reports')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--cache', type=Path, help='Fresh directory to resume a same-day import')
    args = parser.parse_args()
    if args.cache:
        args.cache.mkdir(parents=True, exist_ok=True)
    build(datetime.now(timezone(timedelta(hours=9))).date(), args.cache)
