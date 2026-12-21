import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderNode } from 'claude-code'

import type { AgentSeen, Conso, Detail, Part, Row, Tab } from '../types'

const conso = atom({ plugin: 'eljan-conso', key: 'conso' } as const, null)
const isBusy = atom({ plugin: 'eljan-conso', key: 'isBusy' } as const, false)
const isOpen = atom({ plugin: 'eljan-conso', key: 'isOpen' } as const, false)
const detail = atom({ plugin: 'eljan-conso', key: 'detail' } as const, null)
const agents = atom({ plugin: 'eljan-conso', key: 'agents' } as const, {})
const tab = atom({ plugin: 'eljan-conso', key: 'tab' } as const, 'compo' as Tab)

// Palette from the validated mockup (artifact « Bandeau de consommation », v2).
const C = {
  title: '#e6e6e6',
  body: '#d4d4d4',
  muted: '#9d9d9d',
  dim: '#8b8b8b',
  track: '#3a3a3a',
  marker: '#6e6e6e',
  chip: '#333333',
  calm: '#7aa2d6',
  watch: '#e0a356',
  watchText: '#f0c07a',
  limit: '#f07c6c',
  limitText: '#f5a397',
  heavy: '#c586c0',
  agent: '#9d9d9d',
}

const CATEGORIES: Record<string, { label: string; color: string }> = {
  messages: { label: 'Messages', color: '#7aa2d6' },
  system_tools: { label: 'Outils intégrés', color: '#4ec9b0' },
  system_prompt: { label: 'Prompt système', color: '#dcdcaa' },
  memory_files: { label: 'CLAUDE.md, règles, mémoire', color: '#ce9178' },
  mcp_tools: { label: 'Outils MCP', color: '#c586c0' },
  mcp_instructions: { label: 'Instructions MCP', color: '#b5a1e0' },
  custom_agents: { label: "Définitions d'agents", color: '#6a9955' },
  skills: { label: 'Skills', color: '#9d9d9d' },
}

const TOOL_LABELS: Record<string, string> = {
  Read: 'Lecture de fichiers (Read)',
  Bash: 'Commandes (Bash)',
  Grep: 'Recherche (Grep)',
  Glob: 'Recherche de fichiers (Glob)',
  Edit: 'Modifications (Edit)',
  Write: 'Écritures (Write)',
  Agent: 'Lancements de sous-agents',
  WebFetch: 'Pages web (WebFetch)',
}

const STATES = [
  { min: 80, fill: C.limit, text: C.limitText, hint: 'Compaction automatique imminente : Compacter maintenant, ou Effacer si vous changez de sujet.' },
  { min: 60, fill: C.watch, text: C.watchText, hint: 'Pensez à Compacter quand la tâche en cours est finie.' },
  { min: 0, fill: C.calm, text: C.muted, hint: '' },
]

function k(n: number) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.', ',')} M`
  return `${Math.round(n / 1000)} k`
}

function share(part: number, whole: number) {
  return whole > 0 ? Math.max(0, Math.min(100, (part / whole) * 100)) : 0
}

// Where the engine compacts by itself: the gauge draws a mark there.
const AUTO_COMPACT = 80

type Piece = { color: string; w: number }

// Cuts the gauge's pieces (widths in % of the window) at the auto-compact mark.
function splitAt(pieces: Piece[], at: number): [Piece[], Piece[]] {
  const before: Piece[] = []
  const after: Piece[] = []
  let x = 0
  for (const p of pieces) {
    const end = x + p.w
    if (end <= at) before.push(p)
    else if (x >= at) after.push(p)
    else {
      before.push({ color: p.color, w: at - x })
      after.push({ color: p.color, w: end - at })
    }
    x = end
  }
  return [before, after]
}

function top(rows: Row[], n = 5) {
  return rows
    .filter(r => r.tokens > 0)
    .sort((a, b) => b.tokens - a.tokens)
    .slice(0, n)
}

async function refresh($: EngineInterface) {
  const usage = await $.session.usage()
  const next: Conso = {
    tokens: usage.context.tokens ?? null,
    window: usage.context.window,
    percent: usage.context.percent ?? null,
    usd: usage.cost?.usd ?? null,
  }
  await update($, conso, () => next)
}

// Subagents leave the list shortly after they end: keep what each one used.
async function collectAgents($: EngineInterface) {
  const list = await $.agent.list()
  await update($, agents, prev => {
    const out: Record<string, AgentSeen> = { ...prev }
    for (const a of list) {
      const tokens = (a.usage ?? []).reduce(
        (n, u) =>
          n + u.input_tokens + u.cache_read_input_tokens + u.cache_creation_input_tokens + u.output_tokens,
        0,
      )
      if (tokens > 0) out[a.id] = { type: a.type, tokens }
    }
    return out
  })
}

async function refreshDetail($: EngineInterface) {
  const usage = await $.session.usage({ breakdown: 'summary' })
  const b = usage.context.breakdown
  if (!b) return
  const parts: Part[] = b.categories
    .filter(c => c.id && CATEGORIES[c.id] && !c.isDeferred && c.tokens > 0)
    .map(c => ({ ...CATEGORIES[c.id as string]!, tokens: c.tokens }))
    .sort((a, b2) => b2.tokens - a.tokens)
  const m = b.messageBreakdown
  const heavy = m
    ? top([
        ...m.toolCallsByType.map(t => ({
          label: TOOL_LABELS[t.name] ?? t.name,
          tokens: t.callTokens + t.resultTokens,
        })),
        ...m.attachmentsByType.map(a => ({
          label: a.name === 'image' ? "Captures d'écran" : `Pièces jointes (${a.name})`,
          tokens: a.tokens,
        })),
        { label: 'Vos messages', tokens: m.userMessageTokens },
        { label: 'Réponses de Claude', tokens: m.assistantMessageTokens },
      ])
    : []
  const total = parts.reduce((n, p) => n + p.tokens, 0)
  const next: Detail = { total, parts, heavy }
  await update($, detail, () => next)
}

async function afterTurn($: EngineInterface) {
  await refresh($)
  await collectAgents($)
  if (await read($, isOpen)) await refreshDetail($)
}

// In the VS Code panel (an SDK session) $.session.compact is refused:
// /compact has to go through as a command, which runs it inside a turn.
async function runCommand($: EngineInterface, command: 'compact' | 'clear') {
  try {
    await $.command.run({ command })
  } catch {
    await $.prompt.submit({ text: `/${command}`, wait: false })
  }
}

const LABELS = {
  detailOpen: 'Détail ▴',
  detailClosed: 'Détail ▾',
  optimise: "Rapport d'optimisation",
  compact: 'Compacter',
  clear: 'Effacer',
}

const TABS: { id: Tab; label: string }[] = [
  { id: 'compo', label: 'Composition' },
  { id: 'msgs', label: 'Messages' },
  { id: 'agents', label: 'Sous-agents' },
]

const REPORT_TITLE = 'Optimisation de la consommation'

async function askForReport($: EngineInterface) {
  await refresh($)
  await collectAgents($)
  await refreshDetail($)
  const c = await read($, conso)
  const d = await read($, detail)
  const seen = await read($, agents)
  const byType: Record<string, { tokens: number; runs: number }> = {}
  for (const a of Object.values(seen)) {
    const t = (byType[a.type] ??= { tokens: 0, runs: 0 })
    t.tokens += a.tokens
    t.runs += 1
  }
  const figures = {
    contexte: c,
    postes: d?.parts ?? [],
    plusLourdsDansLesMessages: d?.heavy ?? [],
    sousAgents: byType,
  }
  const text = [
    `Bouton « Rapport d'optimisation » du bandeau de consommation. Fais un rapport d'optimisation de la consommation de tokens, sous forme d'artifact intitulé « ${REPORT_TITLE} » : mets à jour celui qui existe déjà s'il y en a un, sinon crée-le.`,
    '',
    'Le rapport contient :',
    '1. La consommation détaillée de cette session, à partir des chiffres ci-dessous (contexte, postes, ce qui pèse le plus, sous-agents).',
    '2. La tendance de la semaine, si le script `~/.claude/scripts/conso-tokens.py` existe : lance `python3 -I ~/.claude/scripts/conso-tokens.py` sur les 14 derniers jours (sortie avec `| tail -60`). S\'il n\'existe pas, omets cette partie et dis-le en une ligne.',
    "3. Des conseils concrets et chiffrés, du plus rentable au moins rentable, pour réduire la consommation, en s'appuyant sur les consignes du CLAUDE.md du projet (sa section « Économie de contexte » s'il en a une) et sur ce qui pèse vraiment ici. Pour chacun : ce qu'on gagne, et ce que ça coûte.",
    '',
    "Ne modifie aucun fichier du dépôt pour ce rapport. Une fois l'artifact prêt, donne seulement son lien et les trois conseils principaux.",
    '',
    'Chiffres relevés par le bandeau (tokens) :',
    '```json',
    JSON.stringify(figures, null, 2),
    '```',
  ].join('\n')
  await $.prompt.submit({ text, consent: "A cliqué sur le bouton Rapport d'optimisation du bandeau" })
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await update($, isBusy, () => false)
    await refresh($)
    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    await update($, isBusy, () => false)
    await afterTurn($)
    return result
  })

  on('agent.report', async ($, e, next) => {
    await collectAgents($)
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const c = await read($, conso)
    const busy = await read($, isBusy)
    const open = await read($, isOpen)
    const stored = await read($, detail)
    const d: Detail | null =
      stored && Array.isArray(stored.parts) && Array.isArray(stored.heavy) ? stored : null
    const seen = await read($, agents)
    const current = await read($, tab)
    const { Box, Button, Text } = $.ui.resolve(e)
    const isTerminal = e.surface === 'terminal'
    const thin = isTerminal ? 1 : 0.3
    const thick = isTerminal ? 1 : 0.6

    const pct = c?.percent ?? 0
    const state = STATES.find(s => pct >= s.min) ?? STATES[STATES.length - 1]!

    // Each press starts its work and returns at once: waiting for a whole turn
    // here used to leave the band stuck on « En cours… », buttons hidden.
    const optimise = () => {
      void askForReport($).catch(err => $.ui.toast(`Impossible de demander le rapport : ${String(err)}`))
    }

    const act = (command: 'compact' | 'clear') => () => {
      void runCommand($, command)
        .then(() => (command === 'clear' ? update($, agents, () => ({})) : undefined))
        .catch(err => $.ui.toast(`Impossible de lancer /${command} : ${String(err)}`))
    }

    const toggle = async () => {
      const willOpen = !(await read($, isOpen))
      await update($, isOpen, () => willOpen)
      if (willOpen) {
        await collectAgents($)
        await refreshDetail($)
      }
    }

    const track = (fillPct: number, color: string, height: number) => (
      <Box backgroundColor={C.track} height={height} width="100%">
        <Box backgroundColor={color} height={height} width={`${Math.round(fillPct)}%`} />
      </Box>
    )

    // Closed: one gauge in the state's colour. Open: the same gauge cut by category.
    // Either way, a mark at the auto-compact threshold.
    const filled: Piece[] =
      open && d && d.parts.length > 0
        ? d.parts.map(p => ({ color: p.color, w: share(p.tokens, d.total) * (pct / 100) }))
        : [{ color: state.fill, w: pct }]
    const [before, after] = splitAt([...filled, { color: C.track, w: Math.max(0, 100 - pct) }], AUTO_COMPACT)
    const barHeight = open ? thick : thin
    // The band takes whole percentages only (« 26.5% » refuses the whole tree).
    const pieces = (list: Piece[], from: string) =>
      list
        .map(p => ({ ...p, w: Math.round(p.w) }))
        .filter(p => p.w > 0)
        .map((p, i) => (
          <Box key={`${from}${i}`} backgroundColor={p.color} height={barHeight} width={`${p.w}%`} />
        ))
    const gauge = (
      <Box backgroundColor={C.track} height={barHeight} width="100%">
        {pieces(before, 'b')}
        <Box backgroundColor={C.marker} height={barHeight} width={isTerminal ? 1 : 0.25} flexShrink={0} />
        {pieces(after, 'a')}
      </Box>
    )

    const byType: Record<string, { tokens: number; runs: number }> = {}
    for (const a of Object.values(seen)) {
      const t = (byType[a.type] ??= { tokens: 0, runs: 0 })
      t.tokens += a.tokens
      t.runs += 1
    }
    const agentRows = Object.entries(byType)
      .map(([label, v]) => ({ label, ...v }))
      .sort((a, b) => b.tokens - a.tokens)
      .slice(0, 5)
    const agentMax = agentRows[0]?.tokens ?? 0
    const agentTotal = Object.values(byType).reduce((n, a) => n + a.tokens, 0)
    const heavyMax = d?.heavy[0]?.tokens ?? 0
    const messageTokens = d?.parts.find(p => p.label === CATEGORIES.messages!.label)?.tokens ?? 0

    const urgent = state.min > 0
    const button = (key: string, label: string, onPress: () => void, primary = false) => (
      <Button key={key} label={label} onPress={onPress} {...(primary ? { variant: 'primary' as const } : {})} />
    )

    // A row of the detail: label, then a bar (or nothing), then the figure, right-aligned.
    const figure = (text: string, width = 6) => (
      <Box width={width} justifyContent="flex-end" flexShrink={0}>
        <Text color={C.title} tabular>{text}</Text>
      </Box>
    )
    const barRow = (key: string, label: RenderNode | RenderNode[], fillPct: number, color: string, tokens: number) => (
      <Box key={key} gap="md" alignItems="center">
        <Box flexGrow={1} gap="sm" alignItems="center">{label}</Box>
        <Box width={isTerminal ? 16 : 14} flexShrink={0}>{track(fillPct, color, thin)}</Box>
        {figure(k(tokens))}
      </Box>
    )

    const tabCount: Record<Tab, string> = {
      compo: d ? k(d.total) : '—',
      msgs: messageTokens > 0 ? k(messageTokens) : '—',
      agents: agentTotal > 0 ? k(agentTotal) : '0',
    }

    const panel = !d ? (
      <Text color={C.muted}>Détail du contexte indisponible pour l'instant.</Text>
    ) : current === 'compo' ? (
      <Box flexDirection="column" gap="sm">
        <Text color={C.muted}>Ce que Claude relit à chaque appel.</Text>
        {d.parts.map(p => (
          <Box key={p.label} gap="md" alignItems="center">
            <Text color={p.color}>■</Text>
            <Box flexGrow={1}><Text color={C.body} wrap="end">{p.label}</Text></Box>
            {figure(k(p.tokens))}
            <Box width={5} justifyContent="flex-end" flexShrink={0}>
              <Text color={C.dim} tabular>{`${Math.round(share(p.tokens, d.total))} %`}</Text>
            </Box>
          </Box>
        ))}
      </Box>
    ) : current === 'msgs' ? (
      <Box flexDirection="column" gap="sm">
        <Text color={C.muted}>
          {messageTokens > 0 ? `Les 5 plus gros postes, sur ${k(messageTokens)} de messages.` : 'Les 5 plus gros postes des messages.'}
        </Text>
        {d.heavy.length === 0 ? (
          <Text color={C.muted}>Rien de notable pour l'instant.</Text>
        ) : (
          d.heavy.map(row =>
            barRow(row.label, <Text color={C.body} wrap="end">{row.label}</Text>, share(row.tokens, heavyMax), C.heavy, row.tokens),
          )
        )}
      </Box>
    ) : (
      <Box flexDirection="column" gap="sm">
        <Text color={C.muted}>Hors contexte : le total de tous leurs appels, d'où des chiffres plus gros.</Text>
        {agentRows.length === 0 ? (
          <Text color={C.muted}>Aucun sous-agent depuis le chargement du bandeau.</Text>
        ) : (
          agentRows.map(a =>
            barRow(
              a.label,
              [
                <Text key="name" color={C.body} wrap="end">{a.label}</Text>,
                <Text key="runs" color={C.muted} backgroundColor={C.chip} tabular>{` ×${a.runs} `}</Text>,
              ],
              share(a.tokens, agentMax),
              C.agent,
              a.tokens,
            ),
          )
        )}
      </Box>
    )

    return (
      <Box flexDirection="column" gap="md" paddingY="xs">
        {/* Line 1: the figure, then the actions. */}
        <Box gap="md" alignItems="center">
          <Text color={state.fill}>●</Text>
          <Text color={C.muted}>Contexte</Text>
          <Text weight="semibold" color={C.title} tabular>{c?.tokens != null ? k(c.tokens) : '—'}</Text>
          <Text color={C.dim} tabular>{c ? `/ ${k(c.window)}` : 'en attente du premier échange'}</Text>
          <Box flexGrow={1} />
          {busy ? (
            <Text color={C.muted}>En cours…</Text>
          ) : (
            <Box gap="sm">
              {button('detail', open ? LABELS.detailOpen : LABELS.detailClosed, toggle)}
              {button('compact', LABELS.compact, act('compact'), urgent)}
              {button('clear', LABELS.clear, act('clear'))}
            </Box>
          )}
        </Box>

        {/* Line 2: the gauge, its share, the cost. */}
        <Box gap="md" alignItems="center">
          <Box flexGrow={1}>{gauge}</Box>
          <Text color={state.text} tabular>{c?.percent != null ? `${Math.round(pct)} %` : '— %'}</Text>
          {c?.usd != null ? <Text color={C.marker}>·</Text> : null}
          {c?.usd != null ? <Text color={C.muted} tabular>{`${c.usd.toFixed(2).replace('.', ',')} $`}</Text> : null}
        </Box>

        {/* Only near the limit: what to do. */}
        {urgent ? <Text color={state.text}>{`⚠ ${state.hint}`}</Text> : null}

        {open ? (
          <Box flexDirection="column" gap="md" marginTop="xs">
            <Box gap="sm">
              {TABS.map(t => (
                <Button
                  key={`tab-${t.id}`}
                  label={`${t.label} · ${tabCount[t.id]}`}
                  onPress={() => update($, tab, () => t.id)}
                  {...(t.id === current ? {} : { dimColor: true })}
                />
              ))}
            </Box>
            {panel}
            <Box backgroundColor={C.chip} height={isTerminal ? 1 : 0.1} width="100%" />
            <Box gap="md" alignItems="center">
              <Text color={C.dim}>Mis à jour à chaque fin de tour</Text>
              <Box flexGrow={1} />
              {busy ? null : button('optimise', LABELS.optimise, optimise)}
            </Box>
          </Box>
        ) : null}
      </Box>
    )
  })
}
