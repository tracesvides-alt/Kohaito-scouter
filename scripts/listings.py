"""Build the code/name/industry lookup from the JPX month-end list. Requires openpyxl."""
import json
import re
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime
from pathlib import Path
from openpyxl import load_workbook

source = "https://www.jpx.co.jp/markets/statistics-equities/misc/01.html"
sheet = load_workbook(sys.argv[1], read_only=True, data_only=True).active
rows = iter(sheet.values)
assert next(rows)[:3] == ("日付", "コード", "銘柄名")
groups = defaultdict(list)
other = {}
seen, dates = set(), set()
for date, code, name, product, _, industry, *_ in rows:
    if not code:
        continue
    code = str(code)
    if not re.fullmatch(r"[0-9][0-9A-Z]{3,4}", code) or code in seen:
        raise ValueError(code)
    if product == 'PRO Market' or '外国株式' in product:
        other[code] = 'PRO Market' if product == 'PRO Market' else '外国株'
    seen.add(code)
    dates.add(datetime.strptime(str(date), "%Y%m%d").date().isoformat())
    sector = industry.replace("、", "・") if industry != "-" else product
    if sector.startswith("REIT"):
        sector = "REIT・ファンド等"
    groups[sector].append([code, unicodedata.normalize("NFKC", name).strip()])
assert len(dates) == 1 and len(seen) > 3500
out = Path(__file__).resolve().parents[1] / "src/listings.json"
# A line per company keeps future updates reviewable.
dump = lambda x: json.dumps(x, ensure_ascii=False, separators=(",", ":"))
with out.open("w", encoding="utf-8") as file:
    file.write('{"asOf":' + dump(dates.pop()) + ',"source":' + dump(source) + ',"groups":{\n')
    file.write(",\n".join(dump(sector) + ":[\n" + ",\n".join(map(dump, sorted(rows))) + "\n]"
                            for sector, rows in sorted(groups.items())))
    file.write("\n}}\n")
out.with_name('other-markets.json').write_text(
    json.dumps(dict(sorted(other.items())), indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
print(len(seen), "securities,", len(groups), "categories")
