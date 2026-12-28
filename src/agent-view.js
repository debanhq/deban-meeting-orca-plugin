// The page about letting agents look up meetings: the switch Deban Meeting's own settings have, and
// the command for each agent, to be copied. The panel runs nothing and shows no command: what Deban
// gives is put on the clipboard as it is.
const AGENTS = [['claude', 'Claude Code'], ['codex', 'Codex'], ['orca', 'Orca']]

export function createAgentPage({ h, t, icon, render, shown, ask, copy, announce, head, refused }) {
  // Which agent's command was copied last: its button shows a tick.
  let copied = ''

  const copyButton = ([key, name], command) => {
    const done = copied === key
    const label = t('agent_copy', name)
    return h(
      'button',
      {
        type: 'button',
        class: done ? 'btn agent done' : 'btn agent',
        id: `agent-copy-${key}`,
        'aria-label': label,
        title: label,
        onclick: () => {
          if (!copy(command)) return
          copied = key
          announce(t('copy_done'))
          render()
          globalThis.document?.getElementById(`agent-copy-${key}`)?.focus({ preventScroll: true })
        }
      },
      icon(done ? 'check' : 'copy', 16),
      h('span', {}, name)
    )
  }

  function switchCard(agent) {
    const box = h('input', {
      type: 'checkbox',
      id: 'agent-switch',
      role: 'switch',
      'aria-describedby': 'agent-note',
      onchange: (event) => {
        copied = ''
        void ask('record.act', { action: 'agent_access', on: event.target.checked })
      }
    })
    box.checked = agent.on
    return [
      h(
        'section',
        { class: 'card pad agent-card' },
        h('label', { class: 'switch' }, icon('terminal', 18), h('span', {}, t('agent_title')), box),
        // Said before it is turned on as well: where the words of a meeting go.
        h('p', { class: 'short', id: 'agent-note' }, t('agent_sentence'))
      ),
      agent.on && agent.commands ? h('div', { class: 'card pad agents', id: 'agent-commands' }, AGENTS.map((each) => copyButton(each, agent.commands[each[0]]))) : null
    ]
  }

  const openSettings = () =>
    h('button', { type: 'button', class: 'btn', id: 'agent-open-app', onclick: () => ask('record.act', { action: 'show' }) }, t('agent_openApp'))

  return {
    open() {
      copied = ''
      // Read again from Deban, which is started for it where it is the plugin's own and gone.
      void ask('record.act', { action: 'agent_open' })
    },
    state: () => [copied],
    page() {
      const { agent, agentElsewhere, connected, deban } = shown()
      // Where the switch cannot be worked from here, it is worked in Deban's own window.
      const body = agent
        ? switchCard(agent)
        : agentElsewhere || !connected || deban !== 'own'
          ? [openSettings()]
          : [h('p', { class: 'wait', id: 'agent-wait', role: 'status' }, h('span', { class: 'spin', 'aria-hidden': 'true' }), t('s_preparing')), openSettings()]
      return [head(), h('div', { class: 'scroll' }, refused(), body)]
    }
  }
}
