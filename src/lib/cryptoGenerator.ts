import { WORDLIST } from './wordlist.ts'

export type GeneratorMode = 'password' | 'passphrase' | 'pin'
export type SeparatorType = '-' | '_' | '.' | ' ' | ''
export type StrengthLevel = 'weak' | 'fair' | 'strong' | 'very-strong'

export interface PasswordOptions {
  length: number
  uppercase: boolean
  lowercase: boolean
  numbers: boolean
  symbols: boolean
  excludeAmbiguous: boolean
  ensureEachType: boolean
  customExclude: string
}

export interface PassphraseOptions {
  wordCount: number
  separator: SeparatorType
  capitalize: boolean
  includeNumber: boolean
}

export interface PinOptions {
  length: number
  avoidSequences: boolean
}

export interface StrengthReport {
  score: number
  level: StrengthLevel
  label: string
  entropyBits: number
  crackTime: string
  counts: {
    total: number
    uppercase: number
    lowercase: number
    digits: number
    symbols: number
  }
}

export interface GenerationResult {
  value: string
  strength: StrengthReport
}

export const CHAR_SETS = {
  uppercase: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lowercase: 'abcdefghijklmnopqrstuvwxyz',
  numbers: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{}|;:,.<>?/~',
  ambiguous: 'l1Io0O',
} as const

/**
 * Unbiased uniform random integer in [0, max) using Web Crypto rejection sampling.
 */
export function cryptoRandomInt(max: number): number {
  if (max <= 0) return 0
  if (max === 1) return 0
  const range = 0x100000000
  const limit = range - (range % max)
  const buf = new Uint32Array(1)
  while (true) {
    globalThis.crypto.getRandomValues(buf)
    if (buf[0] < limit) {
      return buf[0] % max
    }
  }
}

function shuffleChars(chars: string[]): string[] {
  const arr = [...chars]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = cryptoRandomInt(i + 1)
    const tmp = arr[i]
    arr[i] = arr[j]
    arr[j] = tmp
  }
  return arr
}

function filterPool(pool: string, excludeAmbiguous: boolean, customExclude: string): string {
  const blocked = new Set<string>()
  if (excludeAmbiguous) {
    for (const ch of CHAR_SETS.ambiguous) blocked.add(ch)
  }
  for (const ch of customExclude) {
    blocked.add(ch)
  }
  if (blocked.size === 0) return pool
  return [...pool].filter((ch) => !blocked.has(ch)).join('')
}

export function getActivePools(options: PasswordOptions): string[] {
  const pools: string[] = []
  if (options.uppercase) {
    const p = filterPool(CHAR_SETS.uppercase, options.excludeAmbiguous, options.customExclude)
    if (p.length > 0) pools.push(p)
  }
  if (options.lowercase) {
    const p = filterPool(CHAR_SETS.lowercase, options.excludeAmbiguous, options.customExclude)
    if (p.length > 0) pools.push(p)
  }
  if (options.numbers) {
    const p = filterPool(CHAR_SETS.numbers, options.excludeAmbiguous, options.customExclude)
    if (p.length > 0) pools.push(p)
  }
  if (options.symbols) {
    const p = filterPool(CHAR_SETS.symbols, options.excludeAmbiguous, options.customExclude)
    if (p.length > 0) pools.push(p)
  }
  return pools
}

export function generateRandomPassword(options: PasswordOptions): GenerationResult {
  const pools = getActivePools(options)
  const combined = pools.join('')

  if (!combined) {
    return {
      value: '',
      strength: evaluateStrength('', 0),
    }
  }

  const chars: string[] = []

  if (options.ensureEachType && options.length >= pools.length) {
    for (const pool of pools) {
      chars.push(pool[cryptoRandomInt(pool.length)])
    }
  }

  while (chars.length < options.length) {
    chars.push(combined[cryptoRandomInt(combined.length)])
  }

  const value = shuffleChars(chars).join('')
  const entropyBits = Math.round(options.length * Math.log2(combined.length))

  return {
    value,
    strength: evaluateStrength(value, entropyBits),
  }
}

export function generatePassphrase(options: PassphraseOptions): GenerationResult {
  const words: string[] = []
  for (let i = 0; i < options.wordCount; i++) {
    let word = WORDLIST[cryptoRandomInt(WORDLIST.length)]
    if (options.capitalize) {
      word = word.charAt(0).toUpperCase() + word.slice(1)
    }
    words.push(word)
  }

  let extraBits = 0
  if (options.includeNumber) {
    const num = cryptoRandomInt(100)
    const numStr = num.toString().padStart(2, '0')
    const targetIdx = cryptoRandomInt(words.length)
    words[targetIdx] = `${words[targetIdx]}${numStr}`
    extraBits = Math.log2(100) + Math.log2(words.length)
  }

  const value = words.join(options.separator)
  const entropyBits = Math.round(options.wordCount * Math.log2(WORDLIST.length) + extraBits)

  return {
    value,
    strength: evaluateStrength(value, entropyBits),
  }
}

export function generatePin(options: PinOptions): GenerationResult {
  const digits: string[] = []
  for (let i = 0; i < options.length; i++) {
    let candidate = cryptoRandomInt(10).toString()
    if (options.avoidSequences && digits.length > 0) {
      let guard = 0
      while (guard < 24) {
        const prev = Number(digits[digits.length - 1])
        const curr = Number(candidate)
        const isRepeat = curr === prev
        const isStep = Math.abs(curr - prev) === 1
        if (!isRepeat && !isStep) break
        candidate = cryptoRandomInt(10).toString()
        guard++
      }
    }
    digits.push(candidate)
  }

  const value = digits.join('')
  const effectiveBase = options.avoidSequences ? 7 : 10
  const entropyBits = Math.round(options.length * Math.log2(effectiveBase))

  return {
    value,
    strength: evaluateStrength(value, entropyBits),
  }
}

export function formatCrackTime(entropyBits: number): string {
  if (entropyBits <= 0) return 'Instant'
  // Conservative offline brute-force rate: 10^10 guesses/sec (approx 2^33.2 guesses/sec)
  const guessesPerSecLog2 = Math.log2(1e10)
  // Average crack takes half the keyspace (entropyBits - 1)
  const secondsLog2 = entropyBits - 1 - guessesPerSecLog2

  if (secondsLog2 < 0) return 'Under 1 sec'
  const seconds = Math.pow(2, Math.min(secondsLog2, 100))

  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} sec`
  const minutes = seconds / 60
  if (minutes < 60) return `${Math.round(minutes)} min`
  const hours = minutes / 60
  if (hours < 24) return `${Math.round(hours)} hrs`
  const days = hours / 24
  if (days < 365) return `${Math.round(days)} days`
  const years = days / 365.25
  if (years < 1000) return `${Math.round(years)} yrs`
  if (years < 1_000_000) return `${Math.round(years / 1000)}k yrs`
  if (years < 1_000_000_000) return `${Math.round(years / 1_000_000)}M yrs`
  if (years < 1_000_000_000_000) return `${Math.round(years / 1_000_000_000)}B yrs`
  return 'Centuries+'
}

export function evaluateStrength(value: string, knownEntropyBits?: number): StrengthReport {
  let uppercase = 0
  let lowercase = 0
  let digits = 0
  let symbols = 0

  for (const ch of value) {
    if (ch >= 'A' && ch <= 'Z') uppercase++
    else if (ch >= 'a' && ch <= 'z') lowercase++
    else if (ch >= '0' && ch <= '9') digits++
    else symbols++
  }

  let entropyBits = knownEntropyBits ?? 0
  if (knownEntropyBits === undefined && value.length > 0) {
    let pool = 0
    if (uppercase > 0) pool += 26
    if (lowercase > 0) pool += 26
    if (digits > 0) pool += 10
    if (symbols > 0) pool += 28
    entropyBits = pool > 0 ? Math.round(value.length * Math.log2(pool)) : 0
  }

  let level: StrengthLevel = 'weak'
  let label = 'Weak'
  if (entropyBits >= 80) {
    level = 'very-strong'
    label = 'Very Strong'
  } else if (entropyBits >= 56) {
    level = 'strong'
    label = 'Strong'
  } else if (entropyBits >= 36) {
    level = 'fair'
    label = 'Fair'
  }

  const score = value.length === 0 ? 0 : Math.min(100, Math.max(8, Math.round((entropyBits / 112) * 100)))

  return {
    score,
    level,
    label,
    entropyBits,
    crackTime: formatCrackTime(entropyBits),
    counts: {
      total: value.length,
      uppercase,
      lowercase,
      digits,
      symbols,
    },
  }
}
