export type Conso = {
  tokens: number | null
  window: number
  percent: number | null
  usd: number | null
}

export type Row = { label: string; tokens: number }

export type Part = Row & { color: string }

export type Detail = {
  total: number
  parts: Part[]
  heavy: Row[]
}

export type AgentSeen = { type: string; tokens: number }

export type Tab = 'compo' | 'msgs' | 'agents'

declare module 'claude-code' {
  interface PluginState {
    'eljan-conso': {
      conso: Conso | null
      isBusy: boolean
      isOpen: boolean
      detail: Detail | null
      agents: Record<string, AgentSeen>
      tab: Tab
    }
  }
}
