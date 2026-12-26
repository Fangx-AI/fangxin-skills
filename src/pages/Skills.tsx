import { useEffect, useState } from 'react'
import { ExternalLink } from '../icons'
import type { SkillEntry, SkillStatus } from '../types/skill'
import { fetchPageJson } from '../utils/journalLoader'

const STATUS_LABELS: Record<SkillStatus, string> = {
  public: '公开',
  personal: '自用',
  experiment: '实验中',
  unavailable: '暂未开放下载',
}

const STATUS_ORDER: SkillStatus[] = ['public', 'experiment', 'personal', 'unavailable']

let refreshedSkills: SkillEntry[] | undefined

function validSkills(data: unknown): data is SkillEntry[] {
  return Array.isArray(data) && data.length > 0 && data.every(item =>
    item && STATUS_ORDER.includes(item.status) && typeof item.name === 'string' && item.name.trim() &&
    typeof item.id === 'string' && typeof item.description === 'string' &&
    typeof item.category === 'string' && (item.url === undefined || typeof item.url === 'string'))
}

export function Skills({ initialEntries }: { initialEntries?: SkillEntry[] } = {}) {
  const [entries, setEntries] = useState(refreshedSkills ?? initialEntries ?? [])
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    fetchPageJson('/data/skills.json', signal)
      .then((data) => {
        if (signal.aborted) return
        if (!validSkills(data)) throw new Error('Invalid skills list')
        refreshedSkills = data
        setEntries(data)
      })
      .catch(() => {
        if (!signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [attempt])

  const groups = STATUS_ORDER.map((status) => ({
    status,
    entries: entries.filter((entry) => entry.status === status),
  })).filter((group) => group.entries.length > 0)

  return (
    <div className="reading-column py-12 sm:py-16 md:py-20">
      <h1 className="page-title">Skill</h1>
      <div className="page-divider" />
      <p className="page-intro skill-intro">
        把反复做的事，写成可复用的能力。
        <br />
        这里记录我做过、正在使用和持续迭代的 Skill。
      </p>

      <section className="prose-zh" style={{ marginBottom: '40px' }}>
        <h2>选择与安装</h2>
        <p>官网诊断选 GEO Doctor；品牌文章选 GEO Article Writer；抖音数据整理选 douyin-get；账号经营复盘选抖音账号诊断。</p>
        <p>下面的命令安装主仓库的 4 个技能。方鑫宣传片和 Fangxin Cut 需从各自仓库单独安装。Fangxin Cut 的安装名是 <code>whiteboard-viz</code>，可为口播视频制作白板动效、人后大字和字幕。</p>
        <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>npx -y skills add Fangx-AI/fangxin-skills -g --all</pre>
        <p>想先试一下？用 GEO Doctor 检查自己的网站，请它生成一份能在浏览器里打开的 HTML 报告。抖音转写需要额外配置，详见各工具说明。</p>
      </section>
      {!failed && entries.length === 0 ? (
        <div aria-busy="true" aria-live="polite">
          {Array.from({ length: 6 }).map((_, index) => (
            <div key={index} className="list-row">
              <div className="skeleton-line" style={{ width: '5rem' }} />
              <div className="skeleton-line" style={{ width: `${62 + ((index * 7) % 24)}%` }} />
            </div>
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="skill-message">
          <p role="alert">Skill 列表加载失败，请检查网络后重试。</p>
          <button
            type="button"
            onClick={() => { setFailed(false); setAttempt(value => value + 1) }}
            className="text-sm underline underline-offset-4"
          >
            重新加载
          </button>
        </div>
      ) : (
        <div className="skill-groups">
          {groups.map((group) => (
            <section key={group.status} className="skill-group" aria-labelledby={`skill-${group.status}`}>
              <div className="skill-group__heading">
                <h2 id={`skill-${group.status}`}>{STATUS_LABELS[group.status]}</h2>
                <span>{group.entries.length}</span>
              </div>
              <ul className="skill-list">
                {group.entries.map((entry) => (
                  <li key={entry.id} className="skill-row">
                    <span className="skill-row__category">{entry.category}</span>
                    <div className="skill-row__body">
                      {entry.url ? (
                        <a
                          href={entry.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="skill-row__title"
                        >
                          <span>{entry.name}</span>
                          <ExternalLink className="skill-row__icon" aria-hidden="true" />
                        </a>
                      ) : (
                        <h3 className="skill-row__title">{entry.name}</h3>
                      )}
                      <p>{entry.description}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <style>{`
        .skill-intro {
          max-width: 31em;
          margin-left: auto;
          margin-right: auto;
        }
        .skill-message {
          margin: 0;
          text-align: center;
          color: var(--color-text-2);
          font-size: 15px;
        }
        .skill-groups {
          display: grid;
          gap: 52px;
        }
        .skill-group__heading {
          display: flex;
          align-items: baseline;
          justify-content: space-between;
          padding-bottom: 9px;
          border-bottom: 1px solid var(--color-divider-strong);
        }
        .skill-group__heading h2 {
          margin: 0;
          color: var(--color-text);
          font-family: var(--font-sans-zh);
          font-size: 15px;
          font-weight: 500;
        }
        .skill-group__heading span {
          color: var(--color-text-3);
          font-family: var(--font-sans-zh);
          font-size: 13px;
        }
        .skill-list {
          margin: 0;
          padding: 0;
          list-style: none;
        }
        .skill-row {
          display: grid;
          grid-template-columns: 112px minmax(0, 1fr);
          gap: 20px;
          padding: 18px 0 20px;
          border-bottom: 1px solid var(--color-divider);
        }
        .skill-row__category {
          padding-top: 4px;
          color: var(--color-text-3);
          font-family: var(--font-sans-zh);
          font-size: 13px;
          line-height: 1.5;
        }
        .skill-row__body {
          min-width: 0;
        }
        .skill-row__title {
          display: inline-flex;
          align-items: baseline;
          gap: 0.35rem;
          margin: 0;
          color: var(--color-text);
          font-size: 18px;
          font-weight: 600;
          line-height: 1.45;
          text-decoration: none;
          border-bottom: 1px solid transparent;
        }
        a.skill-row__title:hover,
        a.skill-row__title:focus-visible {
          border-bottom-color: var(--color-text);
        }
        .skill-row__icon {
          width: 0.78em;
          height: 0.78em;
          flex: 0 0 auto;
          color: var(--color-text-3);
        }
        .skill-row__body p {
          margin: 7px 0 0;
          color: var(--color-text-2);
          font-size: 15px;
          line-height: 1.75;
        }
        @media (min-width: 600px) {
          .skill-row__title {
            font-size: 19px;
          }
        }
        @media (max-width: 560px) {
          .skill-groups {
            gap: 42px;
          }
          .skill-row {
            grid-template-columns: 1fr;
            gap: 4px;
          }
          .skill-row__category {
            padding-top: 0;
          }
        }
      `}</style>
    </div>
  )
}
