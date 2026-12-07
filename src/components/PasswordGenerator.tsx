import { useState, useCallback, useEffect, useRef } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  History,
  Moon,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Trash2,
  AlertCircle,
} from 'lucide-react'
import {
  CHAR_SETS,
  generatePassphrase,
  generatePin,
  generateRandomPassword,
  getActivePools,
  type GeneratorMode,
  type GenerationResult,
  type PassphraseOptions,
  type PasswordOptions,
  type PinOptions,
  type SeparatorType,
} from '../lib/cryptoGenerator'

interface HistoryEntry {
  id: string
  value: string
  mode: GeneratorMode
  entropyBits: number
  lengthLabel: string
  revealed: boolean
}

const PASSWORD_LENGTH_PRESETS = [12, 16, 24, 32] as const
const PASSPHRASE_WORD_PRESETS = [4, 5, 6, 8] as const
const PIN_LENGTH_PRESETS = [4, 6, 8, 10] as const

const SEPARATOR_OPTIONS: { value: SeparatorType; label: string; display: string }[] = [
  { value: '-', label: 'Hyphen', display: '-' },
  { value: '_', label: 'Underscore', display: '_' },
  { value: '.', label: 'Dot', display: '.' },
  { value: ' ', label: 'Space', display: 'Space' },
  { value: '', label: 'None', display: 'None' },
]

const MODE_LABELS: { id: GeneratorMode; label: string }[] = [
  { id: 'password', label: 'Password' },
  { id: 'passphrase', label: 'Passphrase' },
  { id: 'pin', label: 'PIN' },
]

function renderTokenizedValue(value: string, masked: boolean) {
  if (!value) {
    return <span className="vault-placeholder">Enable at least one character set to generate</span>
  }
  if (masked) {
    return <span>{'•'.repeat(value.length)}</span>
  }
  return [...value].map((ch, idx) => {
    if (ch >= '0' && ch <= '9') {
      return (
        <span key={idx} className="char-digit">
          {ch}
        </span>
      )
    }
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === ' ') {
      return (
        <span key={idx} className="char-letter">
          {ch}
        </span>
      )
    }
    return (
      <span key={idx} className="char-symbol">
        {ch}
      </span>
    )
  })
}

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const area = document.createElement('textarea')
    area.value = text
    area.setAttribute('readonly', '')
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(area)
    return ok
  } catch {
    return false
  }
}

export default function PasswordGenerator() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window === 'undefined') return 'light'
    const stored = window.localStorage.getItem('keysmith-theme')
    if (stored === 'light' || stored === 'dark') return stored
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })

  const [mode, setMode] = useState<GeneratorMode>('password')
  const [masked, setMasked] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
  const [history, setHistory] = useState<HistoryEntry[]>([])

  const [passwordOpts, setPasswordOpts] = useState<PasswordOptions>({
    length: 16,
    uppercase: true,
    lowercase: true,
    numbers: true,
    symbols: true,
    excludeAmbiguous: true,
    ensureEachType: true,
    customExclude: '',
  })

  const [passphraseOpts, setPassphraseOpts] = useState<PassphraseOptions>({
    wordCount: 5,
    separator: '-',
    capitalize: true,
    includeNumber: true,
  })

  const [pinOpts, setPinOpts] = useState<PinOptions>({
    length: 6,
    avoidSequences: true,
  })

  const [result, setResult] = useState<GenerationResult>(() =>
    generateRandomPassword({
      length: 16,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      excludeAmbiguous: true,
      ensureEachType: true,
      customExclude: '',
    }),
  )

  const copyTimerRef = useRef<number | null>(null)
  const modeTabRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try {
      window.localStorage.setItem('keysmith-theme', theme)
    } catch {
      // Ignore storage errors
    }
  }, [theme])

  const computeCurrent = useCallback((): GenerationResult => {
    if (mode === 'password') return generateRandomPassword(passwordOpts)
    if (mode === 'passphrase') return generatePassphrase(passphraseOpts)
    return generatePin(pinOpts)
  }, [mode, passwordOpts, passphraseOpts, pinOpts])

  const recordInHistory = useCallback(
    (entryResult: GenerationResult, entryMode: GeneratorMode) => {
      if (!entryResult.value) return
      const lengthLabel =
        entryMode === 'passphrase'
          ? `${passphraseOpts.wordCount} words`
          : `${entryResult.value.length} chars`

      setHistory((prev) => {
        if (prev[0]?.value === entryResult.value) return prev
        const next: HistoryEntry = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          value: entryResult.value,
          mode: entryMode,
          entropyBits: entryResult.strength.entropyBits,
          lengthLabel,
          revealed: false,
        }
        return [next, ...prev].slice(0, 8)
      })
    },
    [passphraseOpts.wordCount],
  )

  // Re-generate cleanly whenever mode or options change
  useEffect(() => {
    setResult(computeCurrent())
  }, [computeCurrent])

  const handleRegenerate = useCallback(() => {
    const next = computeCurrent()
    setResult(next)
    recordInHistory(next, mode)
  }, [computeCurrent, mode, recordInHistory])

  const handleCopy = useCallback(
    async (valueToCopy: string, targetId = 'main') => {
      if (!valueToCopy) return
      const ok = await writeClipboard(valueToCopy)
      if (!ok) return
      if (targetId === 'main') {
        recordInHistory(result, mode)
      }
      setCopiedId(targetId)
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => setCopiedId(null), 2200)
    },
    [mode, recordInHistory, result],
  )

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current)
    }
  }, [])

  // Keyboard shortcuts: R to regenerate, C to copy (when focus is not inside text input)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const isInput =
        target?.tagName === 'INPUT' && (target as HTMLInputElement).type === 'text'
      if (isInput || e.metaKey || e.ctrlKey || e.altKey) return

      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault()
        handleRegenerate()
      } else if (e.key === 'c' || e.key === 'C') {
        if (window.getSelection()?.toString()) return
        e.preventDefault()
        void handleCopy(result.value, 'main')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleCopy, handleRegenerate, result.value])

  const handleModeTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const nextIdx =
      e.key === 'ArrowRight'
        ? (idx + 1) % MODE_LABELS.length
        : (idx - 1 + MODE_LABELS.length) % MODE_LABELS.length
    setMode(MODE_LABELS[nextIdx].id)
    modeTabRefs.current[nextIdx]?.focus()
  }

  const toggleHistoryReveal = (id: string) => {
    setHistory((prev) =>
      prev.map((item) => (item.id === id ? { ...item, revealed: !item.revealed } : item)),
    )
  }

  const activePools = mode === 'password' ? getActivePools(passwordOpts) : []
  const hasEmptyPoolError = mode === 'password' && activePools.length === 0

  const activeSegments =
    result.strength.level === 'very-strong'
      ? 4
      : result.strength.level === 'strong'
        ? 3
        : result.strength.level === 'fair'
          ? 2
          : result.value
            ? 1
            : 0

  const segModifier = `strength-seg--${result.strength.level}`

  return (
    <div className="page-shell">
      <main className="workbench">
        <header className="app-header">
          <div className="brand-group">
            <h1 className="brand-title">Keysmith</h1>
            <p className="brand-subtitle">WEB CRYPTO CSPRNG GENERATOR</p>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme((prev) => (prev === 'light' ? 'dark' : 'light'))}
            aria-pressed={theme === 'dark'}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {theme === 'dark' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
        </header>

        <section className="generator-card" aria-label="Password generator controls">
          {/* Mode Tabs */}
          <div className="mode-tabs" role="tablist" aria-label="Generator mode">
            {MODE_LABELS.map((tab, idx) => (
              <button
                key={tab.id}
                ref={(el) => {
                  modeTabRefs.current[idx] = el
                }}
                type="button"
                role="tab"
                id={`tab-${tab.id}`}
                aria-selected={mode === tab.id}
                aria-controls={`panel-${tab.id}`}
                tabIndex={mode === tab.id ? 0 : -1}
                className="mode-tab"
                onClick={() => setMode(tab.id)}
                onKeyDown={(e) => handleModeTabKeyDown(e, idx)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Output Vault */}
          <div className={`vault-box ${hasEmptyPoolError ? 'vault-box--error' : ''}`}>
            <div
              className="vault-display"
              aria-live="polite"
              aria-label={masked ? 'Generated secret hidden' : 'Generated secret'}
            >
              {renderTokenizedValue(result.value, masked)}
            </div>

            <div className="vault-actions">
              <div className="vault-legend" aria-hidden="true">
                <span className="legend-item">
                  <span className="char-letter">Aa</span>
                </span>
                <span className="legend-item">
                  <span className="char-digit">09</span>
                </span>
                <span className="legend-item">
                  <span className="char-symbol">#!</span>
                </span>
              </div>

              <div className="vault-btn-group">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setMasked((prev) => !prev)}
                  aria-pressed={masked}
                  aria-label={masked ? 'Show generated secret' : 'Hide generated secret'}
                  disabled={!result.value}
                >
                  {masked ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
                </button>

                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleRegenerate}
                  aria-label="Regenerate secret"
                  disabled={hasEmptyPoolError}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => void handleCopy(result.value, 'main')}
                  disabled={!result.value}
                >
                  {copiedId === 'main' ? (
                    <>
                      <Check size={16} aria-hidden="true" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy size={16} aria-hidden="true" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* Feedback Banners */}
          {hasEmptyPoolError && (
            <div className="status-banner status-banner--error" role="alert">
              <span className="status-banner-inner">
                <AlertCircle size={14} aria-hidden="true" />
                <span>No characters in pool. Enable a character set or clear exclusions.</span>
              </span>
            </div>
          )}

          {copiedId === 'main' && (
            <div className="status-banner" role="status" aria-live="polite">
              <span className="status-banner-inner">
                <Check size={14} aria-hidden="true" />
                <span>Copied to clipboard.</span>
              </span>
            </div>
          )}

          {/* Strength Meter */}
          <div className="strength-section">
            <div className="strength-meta">
              <span className="strength-label">{result.strength.label}</span>
              <span className="strength-telemetry">
                {result.strength.entropyBits} bits | {result.strength.crackTime}
              </span>
            </div>
            <div className="strength-segments" aria-hidden="true">
              {[1, 2, 3, 4].map((step) => (
                <div
                  key={step}
                  className={`strength-seg ${step <= activeSegments ? segModifier : ''}`}
                />
              ))}
            </div>
          </div>

          {/* Password Mode Controls */}
          {mode === 'password' && (
            <div id="panel-password" role="tabpanel" aria-labelledby="tab-password" className="control-group">
              <div className="control-group">
                <div className="control-header">
                  <label htmlFor="password-length" className="control-label">
                    Length
                  </label>
                  <div className="length-readout">
                    <div className="preset-row" role="group" aria-label="Quick length presets">
                      {PASSWORD_LENGTH_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="pill-btn"
                          aria-pressed={passwordOpts.length === preset}
                          onClick={() => setPasswordOpts((prev) => ({ ...prev, length: preset }))}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <span className="length-badge">{passwordOpts.length}</span>
                  </div>
                </div>

                <input
                  id="password-length"
                  type="range"
                  min={6}
                  max={64}
                  value={passwordOpts.length}
                  onChange={(e) =>
                    setPasswordOpts((prev) => ({ ...prev, length: Number(e.target.value) }))
                  }
                  className="range-slider"
                />
              </div>

              <div className="control-group">
                <span className="control-label">Character sets</span>
                <div className="charset-grid">
                  {(
                    [
                      { key: 'uppercase', name: 'Uppercase', sample: 'A-Z' },
                      { key: 'lowercase', name: 'Lowercase', sample: 'a-z' },
                      { key: 'numbers', name: 'Numbers', sample: '0-9' },
                      { key: 'symbols', name: 'Symbols', sample: '!@#$%' },
                    ] as const
                  ).map((item) => {
                    const checked = passwordOpts[item.key]
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="checkbox"
                        aria-checked={checked}
                        className="charset-toggle"
                        onClick={() =>
                          setPasswordOpts((prev) => ({ ...prev, [item.key]: !prev[item.key] }))
                        }
                      >
                        <span className="charset-info">
                          <span className="charset-name">{item.name}</span>
                          <span className="charset-sample">{item.sample}</span>
                        </span>
                        <span className="checkbox-box" aria-hidden="true">
                          {checked && <Check size={12} strokeWidth={3} />}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="switch-list">
                <button
                  type="button"
                  role="switch"
                  aria-checked={passwordOpts.excludeAmbiguous}
                  className="switch-row"
                  onClick={() =>
                    setPasswordOpts((prev) => ({
                      ...prev,
                      excludeAmbiguous: !prev.excludeAmbiguous,
                    }))
                  }
                >
                  <span className="switch-text">
                    <span className="switch-title">Exclude ambiguous characters</span>
                    <span className="switch-hint">{CHAR_SETS.ambiguous}</span>
                  </span>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={passwordOpts.ensureEachType}
                  className="switch-row"
                  onClick={() =>
                    setPasswordOpts((prev) => ({
                      ...prev,
                      ensureEachType: !prev.ensureEachType,
                    }))
                  }
                >
                  <span className="switch-text">
                    <span className="switch-title">Require every selected character type</span>
                    <span className="switch-hint">Guarantees at least 1 from each enabled set</span>
                  </span>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              </div>

              <div className="disclosure-section">
                <button
                  type="button"
                  className="disclosure-trigger"
                  aria-expanded={showAdvanced}
                  onClick={() => setShowAdvanced((prev) => !prev)}
                >
                  <span className="disclosure-left">
                    <SlidersHorizontal size={14} aria-hidden="true" />
                    <span>Advanced exclusions</span>
                  </span>
                  {showAdvanced ? (
                    <ChevronUp size={16} aria-hidden="true" />
                  ) : (
                    <ChevronDown size={16} aria-hidden="true" />
                  )}
                </button>

                {showAdvanced && (
                  <div className="text-input-group">
                    <label htmlFor="custom-exclude" className="control-label">
                      Exclude specific characters
                    </label>
                    <input
                      id="custom-exclude"
                      type="text"
                      value={passwordOpts.customExclude}
                      onChange={(e) =>
                        setPasswordOpts((prev) => ({ ...prev, customExclude: e.target.value }))
                      }
                      placeholder={'Example: "\\/<>'}
                      className="text-input"
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Passphrase Mode Controls */}
          {mode === 'passphrase' && (
            <div id="panel-passphrase" role="tabpanel" aria-labelledby="tab-passphrase" className="control-group">
              <div className="control-group">
                <div className="control-header">
                  <label htmlFor="word-count" className="control-label">
                    Words
                  </label>
                  <div className="length-readout">
                    <div className="preset-row" role="group" aria-label="Quick word count presets">
                      {PASSPHRASE_WORD_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="pill-btn"
                          aria-pressed={passphraseOpts.wordCount === preset}
                          onClick={() =>
                            setPassphraseOpts((prev) => ({ ...prev, wordCount: preset }))
                          }
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <span className="length-badge">{passphraseOpts.wordCount}</span>
                  </div>
                </div>

                <input
                  id="word-count"
                  type="range"
                  min={3}
                  max={10}
                  value={passphraseOpts.wordCount}
                  onChange={(e) =>
                    setPassphraseOpts((prev) => ({ ...prev, wordCount: Number(e.target.value) }))
                  }
                  className="range-slider"
                />
              </div>

              <div className="control-group">
                <span className="control-label" id="separator-label">
                  Word separator
                </span>
                <div className="preset-row" role="radiogroup" aria-labelledby="separator-label">
                  {SEPARATOR_OPTIONS.map((sep) => (
                    <button
                      key={sep.label}
                      type="button"
                      role="radio"
                      aria-checked={passphraseOpts.separator === sep.value}
                      aria-label={sep.label}
                      className="pill-btn"
                      onClick={() =>
                        setPassphraseOpts((prev) => ({ ...prev, separator: sep.value }))
                      }
                    >
                      {sep.display}
                    </button>
                  ))}
                </div>
              </div>

              <div className="switch-list">
                <button
                  type="button"
                  role="switch"
                  aria-checked={passphraseOpts.capitalize}
                  className="switch-row"
                  onClick={() =>
                    setPassphraseOpts((prev) => ({ ...prev, capitalize: !prev.capitalize }))
                  }
                >
                  <span className="switch-text">
                    <span className="switch-title">Capitalize words</span>
                    <span className="switch-hint">Title-case each word</span>
                  </span>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>

                <button
                  type="button"
                  role="switch"
                  aria-checked={passphraseOpts.includeNumber}
                  className="switch-row"
                  onClick={() =>
                    setPassphraseOpts((prev) => ({
                      ...prev,
                      includeNumber: !prev.includeNumber,
                    }))
                  }
                >
                  <span className="switch-text">
                    <span className="switch-title">Include 2-digit number</span>
                    <span className="switch-hint">Appends random digits to one word</span>
                  </span>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* PIN Mode Controls */}
          {mode === 'pin' && (
            <div id="panel-pin" role="tabpanel" aria-labelledby="tab-pin" className="control-group">
              <div className="control-group">
                <div className="control-header">
                  <label htmlFor="pin-length" className="control-label">
                    PIN digits
                  </label>
                  <div className="length-readout">
                    <div className="preset-row" role="group" aria-label="Quick PIN length presets">
                      {PIN_LENGTH_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          className="pill-btn"
                          aria-pressed={pinOpts.length === preset}
                          onClick={() => setPinOpts((prev) => ({ ...prev, length: preset }))}
                        >
                          {preset}
                        </button>
                      ))}
                    </div>
                    <span className="length-badge">{pinOpts.length}</span>
                  </div>
                </div>

                <input
                  id="pin-length"
                  type="range"
                  min={4}
                  max={12}
                  value={pinOpts.length}
                  onChange={(e) => setPinOpts((prev) => ({ ...prev, length: Number(e.target.value) }))}
                  className="range-slider"
                />
              </div>

              <div className="switch-list">
                <button
                  type="button"
                  role="switch"
                  aria-checked={pinOpts.avoidSequences}
                  className="switch-row"
                  onClick={() =>
                    setPinOpts((prev) => ({ ...prev, avoidSequences: !prev.avoidSequences }))
                  }
                >
                  <span className="switch-text">
                    <span className="switch-title">Avoid repeats and sequences</span>
                    <span className="switch-hint">Blocks adjacent identical or step digits</span>
                  </span>
                  <span className="switch-track" aria-hidden="true">
                    <span className="switch-thumb" />
                  </span>
                </button>
              </div>
            </div>
          )}

          {/* Session History Drawer */}
          <div className="disclosure-section">
            <button
              type="button"
              className="disclosure-trigger"
              aria-expanded={showHistory}
              onClick={() => setShowHistory((prev) => !prev)}
            >
              <span className="disclosure-left">
                <History size={14} aria-hidden="true" />
                <span>Session history ({history.length})</span>
              </span>
              {showHistory ? (
                <ChevronUp size={16} aria-hidden="true" />
              ) : (
                <ChevronDown size={16} aria-hidden="true" />
              )}
            </button>

            {showHistory && (
              <div className="history-panel">
                <div className="history-header">
                  <span className="history-note">In-memory only. Cleared on reload.</span>
                  <button
                    type="button"
                    className="btn-destructive-ghost"
                    onClick={() => setHistory([])}
                    disabled={history.length === 0}
                  >
                    <Trash2 size={14} aria-hidden="true" />
                    <span>Clear history</span>
                  </button>
                </div>

                {history.length === 0 ? (
                  <p className="history-note">
                    Copy or regenerate a secret to keep a temporary session entry here.
                  </p>
                ) : (
                  <ul className="history-list">
                    {history.map((item) => (
                      <li key={item.id} className="history-item">
                        <div className="history-value-wrap">
                          <span className="history-value">
                            {item.revealed ? item.value : '•'.repeat(Math.min(item.value.length, 20))}
                          </span>
                          <span className="history-meta">
                            {item.mode} | {item.lengthLabel} | {item.entropyBits} bits
                          </span>
                        </div>
                        <div className="history-actions">
                          <button
                            type="button"
                            className="icon-btn"
                            aria-pressed={item.revealed}
                            aria-label={item.revealed ? 'Hide history item' : 'Reveal history item'}
                            onClick={() => toggleHistoryReveal(item.id)}
                          >
                            {item.revealed ? (
                              <EyeOff size={14} aria-hidden="true" />
                            ) : (
                              <Eye size={14} aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            className="icon-btn"
                            aria-label="Copy history item"
                            onClick={() => void handleCopy(item.value, item.id)}
                          >
                            {copiedId === item.id ? (
                              <Check size={14} aria-hidden="true" />
                            ) : (
                              <Copy size={14} aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
        </section>

        <footer className="app-footer">
          <span className="status-banner-inner">
            <ShieldCheck size={14} aria-hidden="true" />
            <span>100% local execution via window.crypto.getRandomValues</span>
          </span>

          <div className="shortcut-hints" aria-hidden="true">
            <span className="kbd-hint">
              <kbd className="kbd">R</kbd>
              <span>Regenerate</span>
            </span>
            <span className="kbd-hint">
              <kbd className="kbd">C</kbd>
              <span>Copy</span>
            </span>
          </div>
        </footer>
      </main>
    </div>
  )
}
