import { useEffect, useRef, useState } from 'react'
import { NavLink } from 'react-router-dom'
import { Menu, X } from '../icons'

const NAV_ITEMS = [
  { label: '主页', to: '/' },
  { label: '日志', to: '/journal' },
  { label: 'Skill', to: '/skills' },
  { label: '产品', to: '/products' },
  { label: '联系', to: '/about' },
]

export function SiteNav() {
  const [open, setOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const original = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const desktop = window.matchMedia('(min-width: 48rem)')
    const close = () => setOpen(false)
    desktop.addEventListener('change', close)
    return () => {
      desktop.removeEventListener('change', close)
      document.body.style.overflow = original
    }
  }, [open])

  return (
    <header
      className="ui-sans"
      onKeyDown={event => {
        if (open && event.key === 'Escape') {
          setOpen(false)
          toggle.current?.focus()
        }
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      style={{
        background: 'var(--color-surface-soft)',
        borderBottom: '1px solid var(--color-divider)',
        padding: '20px 0',
      }}
    >
      <div
        className="mx-auto flex items-center justify-between"
        style={{ maxWidth: '800px', padding: '0 15px' }}
      >
        {/* Mobile: just show hamburger; desktop: nav fully right-aligned to match reference site. */}
        <span className="md:hidden text-sm" style={{ color: 'var(--color-text)' }}>
          方鑫三个金
        </span>
        <span className="hidden md:block" />

        <nav className="hidden md:flex items-center justify-end gap-5" style={{ fontSize: '18px' }}>
          {NAV_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}
              style={{
                color: 'var(--color-text)',
                textDecoration: 'none',
                paddingBottom: '2px',
              }}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <button
          ref={toggle}
          type="button"
          className="md:hidden inline-flex items-center justify-center w-9 h-9 -mr-2"
          onClick={() => setOpen((o) => !o)}
          aria-label={open ? '关闭菜单' : '打开菜单'}
          aria-expanded={open}
          aria-controls={open ? 'mobile-nav' : undefined}
          style={{ color: 'var(--color-text)' }}
        >
          {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {open && (
        <nav
          id="mobile-nav"
          className="md:hidden ui-sans"
          style={{
            borderTop: '1px solid var(--color-divider)',
            background: 'var(--color-surface-soft)',
            padding: '8px 15px 14px',
          }}
        >
          <div className="mx-auto flex flex-col" style={{ maxWidth: '800px' }}>
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                onClick={() => setOpen(false)}
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) => `nav-link${isActive ? ' nav-link--active' : ''}`}
                style={{
                  color: 'var(--color-text)',
                  padding: '10px 0',
                  fontSize: '16px',
                  textDecoration: 'none',
                }}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
        </nav>
      )}

      <style>{`
        .nav-link {
          border-bottom: 2px solid transparent;
          transition: border-color 150ms ease, color 150ms ease;
        }
        .nav-link:hover,
        .nav-link:focus-visible,
        .nav-link--active {
          border-bottom-color: var(--color-divider-strong);
        }
        .nav-link:focus-visible,
        button[aria-expanded]:focus-visible {
          outline: 2px solid var(--color-text);
          outline-offset: 4px;
        }
      `}</style>
    </header>
  )
}
