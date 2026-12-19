// A hit is evidence of a mention in the business description, not a judgement on revenue.
export const themes = {
  ai: 'AI',
  robot: 'ロボット',
  chip: '半導体',
  dc: 'データセンター',
  optic: '光通信',
  power: '電力インフラ',
  space: '宇宙',
  defense: '防衛',
  auto: '自動運転・運航',
  drone: 'ドローン',
  quantum: '量子技術',
  security: 'サイバーセキュリティ',
  battery: '蓄電池',
  fusion: '核融合',
  solar: '次世代太陽電池',
}
export const roles = {
  product: '製品・サービス',
  supply: '部材・インフラ',
  research: '研究・実証',
  use: '事業で活用',
  invest: '出資・事業参画',
  mention: '資料に記載（自動）',
}
// Restrict extraction to specific terms, never raw issuer text or a name match.
const signals = {
  ai: /生成AI|フィジカルAI|人工知能|機械学習|深層学習|大規模言語モデル|ディープラーニング|(?<![A-Za-z0-9])AI(?![A-Za-z0-9])/,
  robot:
    /(?:産業用|産業|警備|清掃|点検|建設|遠隔操作|農業用|自走式|搬送|人型|協働|協調|手術支援|自律走行|サービス|物流|多関節|医療用|介護|溶接|装着型|小型|配膳)ロボット|ドローン・ロボット|協働型ロボット|ロボット(?:システム|アーム|ハンド|メーカー|用減速機|向け|用部品|制御|事業|の(?:研究|実証|活用|運用|制御|導入|開発|製造|販売)|による搬送)|ヒューマノイド|ロボティクス/,
  chip: /半導体(?:製造装置|製造|検査|ウエハー?|ウェーハ|材料|関連|デバイス|事業|用|向け|設計|メモリ|商社|パッケージ|の製造|の販売|の開発)?|シリコンウェーハ|EUV露光|フォトマスク|プローブカード|NAND型フラッシュメモリ/,
  dc: /データセンター?|データ・センター?|Data ?Centers?\b/i,
  optic:
    /光(?:通信用|通信|ファイバー?|伝送装置|トランシーバー?|電融合|海底ケーブル|ケーブル)|光学通信用|光配線|光インターコネクト|シリコンフォトニクス/,
  power:
    /送配電|送電線|配電線|変電設備|受変電設備|電力ケーブル|電力系統|電力網|超高圧ケーブル|配電盤|変電所|変圧器|無停電電源装置/,
  space:
    /人工衛星|宇宙工学|宇宙用|宇宙産業|宇宙分野|宇宙ビジネス|宇宙ステーション|超小型衛星|小型SAR衛星|衛星(?:通信|データ|放送事業|コンステレーション|の開発)|通信衛星|観測衛星|宇宙(?:開発|関連事業|機器|事業|輸送|空間|航空研究開発機構)|ロケット(?:エンジン|の開発|の打上)|月面探査/i,
  defense:
    /防衛装備品|防衛装備庁|防衛機器|防衛事業|防衛省向け|防衛装備|防衛分野|防衛関連|防衛システム|防衛製品|防衛用|自衛隊向け/,
  auto: /自動運転(?:車|技術|システム|サービス|レベル|トラック|バス|モビリティ|支援|ソフトウェア)|自動運航船|無人運航船|自律走行車|無人ダンプトラック|自動走行車/,
  drone: /(?<!カー|ワール|セカン|ハイブリッ)ドローン|無人航空機|無人飛行機/,
  quantum: /量子(?:コンピュータ|計算機|暗号通信|アニーリング|コンピューティング|センサ|技術|通信|力学計算機)/,
  security:
    /サイバーセキュリティー?|サイバー攻撃対策|セキュリティ監視|脆弱性診断|不正アクセス対策|標的型攻撃対策|エンドポイントセキュリティ|ネットワークセキュリティ|脆弱性検査|不正アクセス防止|サイバー防御|ランサムウェア対策/,
  battery:
    /系統用蓄電池|リチウムイオン(?:二次|蓄)?電池|全固体電池|蓄電システム|定置用蓄電池|リチウムイオンバッテリー?|蓄電池|レドックスフロー電池|蓄電所|車載用電池|二次電池/,
  fusion: /核融合(?:炉|エネルギー|発電|実験|関連|研究)?|フュージョンエネルギー/,
  solar: /ペロブスカイト(?:型|系|タンデム)?太陽電池|タンデム型太陽電池/,
}
const excluded =
  /事業を終了|事業から撤退|事業を譲渡|事業を廃止|売却しました|取り扱っておりません|行っておりません|該当ありません|中止しました|解散しました|連結の範囲から除外|RPA[（(]ロボティクス/
export function extractMentions(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > 500000) return {}
  const sentences = raw
    .normalize('NFKC')
    .split(/[。\n]/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && !excluded.test(s))
  const result = {}
  for (const [key, pattern] of Object.entries(signals)) {
    for (const part of sentences) {
      const hit = part.match(pattern)
      if (!hit) continue
      if (
        key === 'ai' &&
        hit[0].toUpperCase() === 'AI' &&
        /(?:株式会社|合同会社|有限会社)\s*AI|AI\s*株式会社|AI\s*(?:inside|CROSS|メカテック|ロボティクス|テクノロジー株式会社|[a-z]+株式会社)/i.test(
          part,
        )
      )
        continue
      if (
        /商号変更|社名変更|の普及と融合|技術の普及に伴|関連サービスの急速な発|データセンターの増設や半導体工場の新増設等を背景|への対応など、企業が抱える|等で利用の進む|に代表される、従来型|1990年代まで/.test(
          part,
        )
      )
        continue
      if (
        key === 'ai' &&
        /AI技術の発達や|AI化の進展により|クラウドやAI、IoT、RPA|第4次産業革命.*指し|AIの普及に伴う社会/.test(
          part,
        )
      )
        continue
      if (key === 'power' && /電気事業法上に定義|一般送配電事業者と接続検討/.test(part)) continue
      if (key === 'optic' && /(?:株式会社光通信|光通信株式会社|光通信グループ)/.test(part)) continue
      if (key === 'robot' && /(?:RPA|ロボティック・?プロセス・?オートメーション)/i.test(part)) continue
      if (
        key === 'chip' &&
        /半導体不足|半導体の供給不足|半導体の需給|半導体の供給制約|世界的な半導体の不足/.test(part)
      )
        continue
      result[key] = hit[0]
      break
    }
  }
  return result
}
export function validMention(key, term) {
  return (
    Object.hasOwn(signals, key) &&
    typeof term === 'string' &&
    term.length <= 40 &&
    term.match(signals[key])?.[0] === term
  )
}
