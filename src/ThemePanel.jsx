import React from 'react'
import { ExternalLink } from 'lucide-react'
import { useApp, fmt } from './ui.jsx'
import { themes, roles, toggleTag } from './themes.js'

export function ThemeFilter({ value: f, edit }) {
  const {
    themeIndex: { byCode, counts },
  } = useApp()
  return (
    <fieldset className="theme-filter">
      <legend>
        先進テーマ <small>複数選択可</small>
      </legend>
      <div className="theme-options">
        {Object.entries(themes).map(([id, name]) => (
          <button
            key={id}
            type="button"
            aria-label={name}
            aria-pressed={f.tags.includes(id)}
            onClick={() => edit(toggleTag(f, id))}
          >
            {name} <span>{counts[id]}</span>
          </button>
        ))}
      </div>
      {f.tags.length > 1 && (
        <label className="check">
          <input
            type="checkbox"
            checked={f.allTags}
            onChange={(e) => edit({ ...f, allTags: e.target.checked })}
          />
          選んだすべてのテーマに該当
        </label>
      )}
      <label>
        関わり方
        <select
          aria-label="テーマとの関わり方"
          value={f.themeRole}
          onChange={(e) => edit({ ...f, themeRole: e.target.value })}
        >
          <option value="">すべての関わり方</option>
          <option value="reviewed">個別確認のみ（自動抽出を除く）</option>
          {Object.entries(roles).map(([key, label]) => (
            <option value={key} key={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <small>
        テーマ付き {fmt(byCode.size)}銘柄。数字は全体の該当数で、重複を含みます。
        {f.tags.length > 1 && !f.allTags ? '選んだテーマのどれかに該当する銘柄を表示します。' : ''}
        ※は有報の関連語から自動抽出。未掲載の企業もあります。
      </small>
    </fieldset>
  )
}
export function ThemePanel({ code }) {
  const entry = useApp().themeIndex.byCode.get(code)
  if (!entry) return null
  return (
    <section className="theme-panel" aria-label="先進テーマ">
      <h3>先進テーマ</h3>
      {entry.evidence.map(({ role, tags, note, url, filed }, i) => (
        <div className="theme-source" key={i}>
          <div className="theme-line">
            {tags.map((key) => (
              <b key={key}>{themes[key]}</b>
            ))}
            <small>{roles[role]}</small>
          </div>
          <p>{note}</p>
          <a href={url} target="_blank" rel="noreferrer">
            {filed ? '有報PDF ・ ' + filed + ' 提出' : '公表資料 ・ ' + entry.checked + ' 確認'}{' '}
            <ExternalLink size={12} />
          </a>
        </div>
      ))}
      <small>
        {entry.tags.length > entry.direct.size ? '自動抽出は関連語の記載のみを示します。' : ''}
        売上比率や業績への影響は評価していません。スコアには加算しません。
      </small>
    </section>
  )
}
