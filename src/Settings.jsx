import { RiskMethod } from './DividendRisk.jsx'
import { encodeBackup, decodeBackup } from './privateBackup.js'
import { previousSettings, clearPositions } from './preferences.js'
import { backupPreview, previewCsv } from './importReview.js'
import { clearIndividualCache } from './store.js'
import { deleteAccess } from './localAccess.js'
import { openCache } from './useUniverse.js'
import { storageKey } from './useCloses.js'
import React, { useState, useRef, useEffect } from 'react'
import { Upload, Download, ExternalLink, ChevronRight, RefreshCw, Pause } from 'lucide-react'
import { forecastCount } from './dividends.js'
import { directory, listingDate, listingSource } from './directory.js'
import { csvExample, download, parseCSV, restore } from './store.js'
import { objectives, weights, categories, alerts } from './finance.js'
import { Dialog, useApp, pct, match } from './ui.jsx'

export function Method({ close }) {
  return (
    <Dialog title="スコアの見方" close={close} wide>
      <p>
        一覧は「安定性」「バランス」「値上がり」を切り替えて、保有状況にかかわらず同じ配点で比較できます。
      </p>
      <div className="weightrow">
        <b>評価項目</b>
        {objectives.map((x) => (
          <small key={x}>{x}</small>
        ))}
      </div>
      {categories.map((c, i) => (
        <div className="weightrow" key={i}>
          <span>{c}</span>
          {weights.map((w, j) => (
            <b key={j}>{w[i]}</b>
          ))}
        </div>
      ))}
      <p className="subtle">
        一覧では保有株との相性を除き、各項目の得点を合計して100点に換算します。予想等で評価できない項目には直近の決算実績を使います。残った欠損は配点の半分を加え、少ない情報で極端な点が出るのを抑えます。無配・赤字の場合は配当余力を0点とします。
      </p>
      <p>
        「総合」は取得済みのデータ、「実績」は年次決算、「併用」は両方を採点に使用しています。評価できた配点が40点分に満たないものは「暫定」です。採点材料がない場合は業種の中央値を参考表示し、個別順位は付けません。
      </p>
      <p>
        買い候補の点数は別計算です。保有株がある場合は業種分散の相性も含め、取得できた項目のみを100点に換算します。
      </p>
      <RiskMethod />
      <h3>候補を選ぶ条件</h3>
      <p>
        現在の評価額か配当収入の30%を超える業種は順位を下げます。上限を指定すると、購入後の両方の比率が上限内に収まる最大株数を計算します。1単位も買えないときは候補から外します。
      </p>
      <p>
        配当未定、無配、減配予想、EPS未公表・赤字、配当性向100%超、EPS予想の5%超下方修正などは除外。評価対象が50点分未満、総合40点未満も見送ります。
      </p>
      <p>
        安定性は3年以上非減配、配当性向80%以下、高値からの下落40%以内、取得時は年率変動率40%以下。値上がり重視はEPS成長がプラスで、純利益の15%超の減益予想を除きます。
      </p>
      <p>
        値上がり重視では、高値から25%以上下げ、EPS成長10%以上、純利益成長がプラス、比較利回り2%未満から現在2.5%以上、PERも低下し、利回りが過去上位10%または比較点の1.5倍以上の銘柄を優先します。比較点がない銘柄も通常の評価対象です。
      </p>
      <h3>配当利回りの読み方</h3>
      <p>
        「予想」は予想年間配当、「実績」は直近決算の年間配当を取得した株価で割った値です。「最新期」はZENITH
        Codeが直近の終値で計算した値で、会社予想があれば予想を含み、なければ実績を使います。
      </p>
      <p>
        「期末参考」は同じ決算期の単体配当性向（％）を単体PER（倍）で割った概算値です。現在の利回りとは異なります。絞り込みから期末参考を除外できます。計算できない場合は「—」を表示します。
      </p>
      <p>
        高配当・連続増配・成長株の押し目も全銘柄が対象です。押し目順は条件該当銘柄を優先し、ほかは利益成長と下落率で並べます。高値がない場合の1か月騰落率は参考値で、押し目条件の判定には使いません。
      </p>
      <h3>データの読み方</h3>
      <p>
        増配年数と年平均増配率（CAGR）は年次実績を使用。EDINETの配当実績は分割未調整です。配当性向は予想年間配当÷予想EPS。EPS・純利益の成長率は今期予想と前期実績の比較。「実」の付いた数値は直近の実績同士の比較や実績値です。起点が赤字またはゼロの増減率は非表示です。
      </p>
      <p>
        固定例では年初来高値を使い、フジクラの比較点は2026年10月14日の会社予想と終値です。J-Quantsでは約52週間の高値と、過去3年に550日以上の有効データがある場合に日別予想利回り・PERの中央値を算出します。短い履歴では順位を計算しません。
      </p>
      <p>
        営業CF＋投資CFで簡易FCFを算出。金融銘柄に自己資本比率やFCFの一律評価は行いません。特別配当の内訳、株式分割や不規則な決算の前後は開示でもご確認ください。
      </p>
    </Dialog>
  )
}

export function Alerts({ close }) {
  const { stocks, prefs, open } = useApp(),
    list = alerts(stocks, prefs.targets)
  const other = stocks.filter((s) => prefs.targets[s.code] && !list.includes(s))
  return (
    <Dialog title="利回りアラート" close={close}>
      <p>アプリを開いたときやデータ更新時に判定します。目標利回りは銘柄詳細で設定できます。</p>
      {['条件に到達', '目標を待っている銘柄'].map((t, i) => (
        <div key={t}>
          <h3>{t}</h3>
          {[list, other][i].length ? (
            [list, other][i].map((s) => (
              <button key={s.code} className="line split alarm" onClick={() => open('detail', s.code)}>
                <div>
                  {s.name}　{pct(s.yld)}
                  <small>
                    {s.opportunity ? '利回り上昇と利益成長を検出　' : ''}
                    {prefs.targets[s.code] ? '目標 ' + pct(prefs.targets[s.code]) : ''}
                  </small>
                </div>
                <ChevronRight size={19} />
              </button>
            ))
          ) : (
            <p className="subtle">該当銘柄はありません。</p>
          )}
        </div>
      ))}
    </Dialog>
  )
}
export function Settings({ close }) {
  const {
    dividends,
    ranking,
    original: stocks,
    stocks: displayed,
    prefState,
    schedule,
    universe,
    closing,
    prefs,
    replace,
    notify,
    put,
    p,
    open,
  } = useApp()
  const [note, message] = useState(''),
    [busy, running] = useState(false),
    [query, setQuery] = useState(''),
    [master, setMaster] = useState([]),
    [status, setStatus] = useState(''),
    [delay, wait] = useState(25000)
  const secret = useRef(),
    ctl = useRef(),
    waiter = useRef()
  const remote = stocks.filter((s) => s.source !== 'snapshot').length
  const stop = () => {
    ctl.current?.abort()
    waiter.current?.()
  }
  useEffect(() => () => stop(), [])
  const password = useRef()
  const [working, workingOn] = useState(false)
  const locked =
    working ||
    busy ||
    universe.busy ||
    dividends.sync.busy ||
    dividends.running ||
    schedule.busy ||
    closing.busy
  const catalogCodes = () =>
    new Set([...directory.keys(), ...ranking.byCode.keys(), ...stocks.map((s) => s.code)])
  async function perform(task) {
    if (working) return
    workingOn(true)
    try {
      await task()
    } catch (e) {
      message(
        e.name === 'Error' ? e.message : '処理を完了できませんでした。保存領域とファイルを確認してください。',
      )
    } finally {
      workingOn(false)
    }
  }
  async function backupFile() {
    const pass = password.current?.value
    if (!pass && !confirm('保有情報を暗号化せず保存します。自分専用の場所に保管してください。続けますか？'))
      return
    const text = await encodeBackup(prefs, pass)
    download(pass ? 'scouter-encrypted.json' : 'scouter-private.json', text, 'application/json')
    if (password.current) password.current.value = ''
  }
  async function restoreSettings(settings, duplicates = 0) {
    const summary = backupPreview(prefs, settings, catalogCodes(), duplicates)
    if (!confirm(summary + '\nこの内容で復元しますか？')) return
    if (!(await replace(settings))) return
    notify('復元しました')
    close()
  }
  async function clearLocal(type) {
    const label = {
      portfolio:
        '保有・お気に入り・通知・診断条件と復旧用の控えを削除します。接続中は営業日の同期対象も更新されます。',
      access:
        'この端末の個別取得キーと同期資格を削除します。サーバー側の監視銘柄も削除する場合は先に「自動更新」から接続を解除してください。',
      cache:
        '取得した株価・決算・予想・専用リンクの終値・途中データを削除します。保有情報とCSVは残ります。自動更新を設定中の場合は再取得されます。',
    }[type]
    if (!confirm(label + '\n他のタブを閉じてから実行してください。元に戻せません。続けますか？')) return
    if (type === 'portfolio') await clearPositions(prefState)
    else {
      const db = await openCache()
      try {
        if (type === 'access') {
          await deleteAccess()
          await db.entry('schedule-link', null)
        } else {
          await db.clearMarket()
          await clearIndividualCache()
          for (const k of ['kohaito_forecasts_v1', 'kohaito_annual_v1', storageKey])
            localStorage.removeItem(k)
        }
      } finally {
        db.close()
      }
    }
    location.reload()
  }
  async function upload(e, backup) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      if (file.size > 12e6) throw Error('12MB以下のファイルを選択してください。')
      const text = await file.text()
      if (backup) {
        const decoded = await decodeBackup(text, password.current?.value)
        const settings = restore(decoded, catalogCodes(), prefs)
        await restoreSettings(settings, JSON.parse(decoded).settings.favs.length - settings.favs.length)
        return
      }
      const rows = parseCSV(text)
      const known = new Map(stocks.map((s) => [s.code, s]))
      for (const s of displayed)
        if (!known.has(s.code) || known.get(s.code).date < s.date) known.set(s.code, s)
      const report = previewCsv(rows, known)
      if (!report.accepted.length) {
        message(report.message)
        return
      }
      if (confirm(report.message + '\n対象の銘柄を取り込みますか？')) {
        await put(report.accepted)
        message(report.accepted.length + '銘柄を更新しました。除外 ' + report.skips.length + '件。')
      }
    } catch (e) {
      message(e.message)
    }
  }
  async function run(mode, row) {
    if (ctl.current) return
    const key = secret.current.value.trim()
    if (!key) return setStatus('APIキーを入力してください')
    const controller = new AbortController()
    ctl.current = controller
    running(true)
    const fetchData = async (info) => {
      const res = await fetch('/api/market', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, ...info }),
        signal: controller.signal,
      })
      if (!res.headers.get('content-type')?.includes('json'))
        throw Error('接続できません。VercelのAPI設定を確認してください。')
      const data = await res.json()
      if (!res.ok) throw Object.assign(new Error(data.message), { status: res.status })
      return data
    }
    try {
      if (mode === 'master') {
        setStatus('銘柄一覧を取得しています…')
        const list = await fetchData({})
        setMaster(list)
        setStatus(list.length + '銘柄。追加する銘柄を検索するか、まとめて更新できます。')
        return
      }
      const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' })
      const byCode = new Map(stocks.map((s) => [s.code, s]))
      const queue =
        mode === 'single'
          ? [row]
          : master.filter(
              (s) =>
                (mode === 'all' || (mode === 'held' ? !!prefs.hold[s.code] : byCode.has(s.code))) &&
                byCode.get(s.code)?.synced !== today,
            )
      let ok = 0,
        skipped = 0
      for (const item of queue) {
        if (controller.signal.aborted) throw new DOMException('中断', 'AbortError')
        setStatus(ok + skipped + 1 + ' / ' + queue.length + '　' + item.name + ' を更新中')
        try {
          const s = await fetchData(item)
          if (byCode.get(s.code)?.date > s.date) {
            skipped++
          } else {
            await put([{ ...s, synced: today }])
            ok++
          }
        } catch (e) {
          if (e.status !== 422) throw e
          skipped++
        }
        if (ok + skipped < queue.length)
          await new Promise((resolve) => {
            const t = setTimeout(resolve, delay)
            waiter.current = () => {
              clearTimeout(t)
              resolve()
            }
          })
      }
      setStatus(
        ok +
          '銘柄を更新。' +
          skipped +
          '銘柄をスキップ（古いデータまたは開示なし）。一括更新は本日の取得済み分を除きます。',
      )
    } catch (err) {
      setStatus(err.name === 'AbortError' ? '更新を停止しました。完了した銘柄は保存済みです。' : err.message)
    } finally {
      ctl.current = null
      running(false)
    }
  }
  return (
    <Dialog
      title="データ設定"
      close={() => {
        stop()
        close()
      }}
      wide
    >
      <button className="primary full" onClick={() => open('universe')}>
        <RefreshCw />
        全銘柄を更新
      </button>
      <button className="secondary full" onClick={() => open('schedule')}>
        自動更新の設定・利用枠
      </button>
      {closing.data && (
        <p className="hint">
          {closing.data.date}{' '}
          の終値をこのブラウザに読み込みました。手入力・CSVと同日以降の株価を優先しています。「銘柄を探す」の終値の欄で反映件数の確認と取り消しができます。
        </p>
      )}
      {universe.active && (
        <p className="hint">
          現在は全銘柄の集計を表示中です。下の個別データ・CSVをランキングに反映するには、全銘柄の更新画面で「固定例・個別データの表示に戻す」を選んでください。
        </p>
      )}
      <div className="hint">
        <b>
          保有登録用 {directory.size.toLocaleString('ja-JP')}銘柄 ・ 個別分析 {stocks.length}銘柄（更新・追加{' '}
          {remote}）
        </b>
        <p>
          銘柄検索は
          <a target="_blank" rel="noreferrer" href={listingSource}>
            東証上場銘柄一覧
          </a>
          （{listingDate}）を加工して使用しています。銘柄名と業種だけでも保有登録できます。
        </p>
        <p>
          初期表示は国内普通株の決算実績（収録日 {ranking.date ?? '読込中'}
          ）と2026年12月14日基準の24銘柄の固定例を使います。最新の株価や予想は「全銘柄を更新」で取得してください。保有株数と取得単価はこの端末に保存します。自動更新に接続すると、保有・お気に入りの銘柄コードと取得結果を暗号化して非公開ストレージに保存します。
        </p>
      </div>
      {(dividends.sync.codes.length > 0 || dividends.sync.auto) && (
        <button className="secondary full" onClick={() => open('forecasts')}>
          保有株の予想配当を更新・自動更新の設定
        </button>
      )}
      <details>
        <summary>配当データの出典と取得方法</summary>
        <p>
          保有画面の「予想配当を更新」から、本人用の
          <a href="https://zenithcode.net/docs/dividends" target="_blank" rel="noreferrer">
            ZENITH Code
          </a>
          またはJ-Quantsのキーで年間予想と終値を更新できます。保有画面の個別更新は保有株と業種分散の計算に使います。ランキングと候補の全体を更新する場合は「全銘柄を更新」を使います。
        </p>
        <p>
          分析用の固定例に加え、保有銘柄の年間配当には、決算短信・修正資料で確認した{forecastCount}
          銘柄の会社予想を収録しています（2026年12月15日時点の固定資料）。
        </p>
        <p>
          年間予想のない国内株は1株配当の実績を表示します。
          {dividends.asOf && '収録実績の取得日 ' + dividends.asOf + '。'}{' '}
          銘柄登録後・アプリ起動時に、原則1日1回、証券コードのみをアプリのサーバー経由でjfinanceへ送信します。保有株数や取得単価は送信しません。実績は開示時の金額で、分割・併合などにより現在の株数で換算できない場合があります。
        </p>
        <p>
          出典　
          <a href="https://disclosure2.edinet-fsa.go.jp/" target="_blank" rel="noreferrer">
            EDINET閲覧（提出）サイト
          </a>
          、
          <a
            href="https://www.digital.go.jp/resources/open_data/public_data_license_v1.0"
            target="_blank"
            rel="noreferrer"
          >
            PDL1.0
          </a>
          <br />
          EDINET閲覧（提出）サイトをもとに{' '}
          <a href="https://jfnc.org/ja/" target="_blank" rel="noreferrer">
            jfinance
          </a>{' '}
          作成。高配当スカウターで年次実績を抽出し、EPS成長率・純利益成長率・配当性向を計算。
        </p>
      </details>
      <details open>
        <summary>J-Quantsで株価・予想配当を取得</summary>
        <p className="subtle">
          この欄のキーは入力中だけ使い、このアプリのサーバーを経由してJ-Quantsへ送信します。ここで入力したキーは保存しません。保有株数・取得単価は送りません。
          <a href="https://jpx-jquants.com/ja/" target="_blank" rel="noreferrer">
            利用登録 <ExternalLink size={13} />
          </a>
        </p>
        <div className="inline keyrow">
          <input
            autoComplete="off"
            ref={secret}
            type="password"
            disabled={busy}
            placeholder="J-Quants V2 APIキー"
            aria-label="APIキー"
          />
          <button disabled={busy} className="secondary" onClick={() => run('master')}>
            接続
          </button>
        </div>
        <p className="subtle">
          無料プランには約12週間の遅れがあります。現在の表示より古いデータは上書きしません。更新中はこの画面を開いてください。
        </p>
        {master.length > 0 && (
          <>
            <input
              type="search"
              value={query}
              placeholder="例　5803、フジクラ"
              aria-label="J-Quantsの銘柄検索"
              onChange={(e) => setQuery(e.target.value)}
            />
            {query &&
              master
                .filter((s) => match(s, query))
                .slice(0, 6)
                .map((s) => (
                  <button
                    key={s.code}
                    className="split line alarm"
                    disabled={busy}
                    onClick={() => run('single', s)}
                  >
                    {s.code}　{s.name}
                    <RefreshCw size={16} />
                  </button>
                ))}
            <label>
              連続取得の間隔
              <select disabled={busy} value={delay} onChange={(e) => wait(+e.target.value)}>
                <option value="25000">25秒（低速）</option>
                <option value="2400">2.4秒</option>
                <option value="1300">1.3秒</option>
              </select>
            </label>
            {!!p.count && (
              <>
                <button className="secondary full" disabled={busy} onClick={() => run('held')}>
                  保有銘柄のデータだけ取得
                </button>
                <p className="subtle">
                  対象の国内普通株のコード・名称・業種を1銘柄ずつ送信します。取得した株価を優先し、保有登録時に手入力した配当は維持します。
                </p>
              </>
            )}
            <div className="actions">
              <button className="secondary" disabled={busy} onClick={() => run('saved')}>
                収録銘柄を更新
              </button>
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      '国内普通株を順番に取得します。長時間かかります。途中で止めて当日中に再開できます。',
                    )
                  )
                    run('all')
                }}
              >
                東証全業種を取得
              </button>
            </div>
          </>
        )}
        {busy && (
          <button className="danger" onClick={stop}>
            <Pause size={15} />
            停止
          </button>
        )}
        {status && (
          <p className="hint" role="status">
            {status}
          </p>
        )}
      </details>
      <details>
        <summary>銘柄データをCSVで追加・更新</summary>
        <p>
          株価・年間配当・EPSは1株当たり円、率は%単位。historyは分割調整した年次実績を古い順に「|」で区切ります。コード・銘柄名・業種を銘柄一覧と照合し、不一致の行は取り込みません。予想対象期末（forecastEnd）は年-月-日で入力してください。未指定の銘柄は買い候補と通知から外れます。見本の行は自動で除外します。UTF-8形式で保存してください。
        </p>
        <div className="actions">
          <button className="secondary" onClick={() => download('stocks.csv', csvExample(), 'text/csv')}>
            <Download size={16} />
            ひな形
          </button>
          <label className="secondary file">
            <Upload size={16} />
            CSVを選ぶ
            <input
              type="file"
              accept=".csv"
              disabled={working}
              onChange={(e) => perform(() => upload(e, false))}
            />
          </label>
        </div>
        {note && <p className="hint">{note}</p>}
      </details>
      <details>
        <summary>保有情報のバックアップ・復元</summary>
        <p>
          保有株、取得単価、お気に入り、目標利回り、診断条件を含むファイルです。別端末で追加銘柄を使う場合は、先に同じ銘柄を取り込んでください。
        </p>
        <label>
          暗号化用パスワード（任意・12文字以上）
          <input
            type="password"
            ref={password}
            autoComplete="new-password"
            maxLength={256}
            placeholder="空欄の場合は平文で保存"
          />
        </label>
        <p>
          暗号化したファイルの復元には同じパスワードが必要です。紛失時は復旧できません。APIキーはバックアップに含みません。
        </p>
        <div className="actions">
          <button className="secondary" disabled={working} onClick={() => perform(backupFile)}>
            バックアップ
          </button>
          <label className="secondary file">
            復元する
            <input
              type="file"
              accept=".json"
              disabled={working}
              onChange={(e) => perform(() => upload(e, true))}
            />
          </label>
          <button
            className="link"
            disabled={working}
            onClick={() => perform(() => restoreSettings(previousSettings()))}
          >
            前回の保存内容に戻す
          </button>
        </div>
        {note && <p className="hint">{note}</p>}
      </details>
      <details>
        <summary>この端末のデータ管理</summary>
        <p>
          保有情報と取得結果はブラウザに期限なく残ります。専用リンクは繰り返し使えるため、他の人に共有しないでください。共有端末では利用後にデータを削除してください。
        </p>
        <div className="stack">
          {[
            ['access', '保存したキー・同期資格を削除'],
            ['cache', '取得キャッシュを削除'],
            ['portfolio', '保有情報と設定を削除'],
          ].map(([type, label]) => (
            <button
              type="button"
              className="danger"
              disabled={locked}
              key={type}
              onClick={() => perform(() => clearLocal(type))}
            >
              {label}
            </button>
          ))}
        </div>
        {locked && <p>通信・保存の終了後に操作できます。</p>}
        {note && <p className="hint">{note}</p>}
      </details>
      <details>
        <summary>出典と注意点</summary>
        <p>
          固定例は各社の決算発表、Yahoo!ファイナンスの株価・業績推移、マネックス証券の配当情報、みんかぶの時系列を参照した比較用の試算です。連続増配は確認できた期間を表示。予想は変動します。実際の投資前に最新開示をご確認ください。
        </p>
        <a href="https://www2.jpx.co.jp/disc/58030/140120261109570131.pdf" target="_blank" rel="noreferrer">
          フジクラの予想修正（11月10日）
        </a>{' '}
        ｜{' '}
        <a href="https://jpx-jquants.com/ja/spec" target="_blank" rel="noreferrer">
          J-Quants API
        </a>
      </details>
    </Dialog>
  )
}
