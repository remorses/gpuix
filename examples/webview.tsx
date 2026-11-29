/** Browser-chrome skeleton: GPUIX owns the chrome, the OS webview owns the page. */

import React, { useState } from 'react'
import { render } from '@gpuix/react'

const C = {
  background: '#11111b',
  chrome: '#1e1e2e',
  raised: '#313244',
  text: '#cdd6f4',
  muted: '#a6adc8',
  accent: '#89b4fa',
}

function ChromeButton({ label, onClick }: { label: string; onClick(): void }) {
  return (
    <div
      style={{
        width: 34,
        height: 30,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: C.raised,
        borderRadius: 7,
        cursor: 'pointer',
      }}
      onClick={onClick}
    >
      <text style={{ color: C.text, fontSize: 15 }}>{label}</text>
    </div>
  )
}

function App() {
  const [address, setAddress] = useState('https://example.com')
  const [url, setUrl] = useState('https://example.com')
  const [title, setTitle] = useState('GPUIX WebView')
  const [commands, setCommands] = useState(0)
  const [command, setCommand] = useState<{ type: 'reload' | 'goBack' | 'goForward'; id: number }>()

  function navigate() {
    const next = /^https?:\/\//.test(address) ? address : `https://${address}`
    setAddress(next)
    setUrl(next)
  }

  function send(type: 'reload' | 'goBack' | 'goForward') {
    const id = commands + 1
    setCommands(id)
    setCommand({ type, id })
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: C.background,
      }}
    >
      <div
        style={{
          height: 46,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          paddingLeft: 10,
          paddingRight: 10,
          backgroundColor: C.chrome,
          borderBottomWidth: 1,
          borderColor: C.raised,
        }}
      >
        <ChromeButton label="‹" onClick={() => send('goBack')} />
        <ChromeButton label="›" onClick={() => send('goForward')} />
        <ChromeButton label="⟳" onClick={() => send('reload')} />
        <input
          value={address}
          placeholder="Enter a URL"
          onChange={(event) => setAddress(event.value ?? '')}
          onKeyDown={(event) => {
            if (event.key === 'enter') navigate()
          }}
          style={{
            flexGrow: 1,
            minWidth: 0,
            height: 30,
            color: C.text,
            fontSize: 13,
            backgroundColor: C.raised,
            borderRadius: 7,
            paddingLeft: 10,
            paddingRight: 10,
          }}
        />
        <ChromeButton label="Go" onClick={navigate} />
      </div>
      <div style={{ flexGrow: 1, minHeight: 0, position: 'relative' }}>
        <webview
          src={url}
          command={command}
          onTitleChange={(event) => setTitle(event.value ?? 'GPUIX WebView')}
          onLoadFinish={(event) => {
            if (event.value) setAddress(event.value)
          }}
          style={{ width: '100%', height: '100%' }}
        />
      </div>
      <div
        style={{
          height: 24,
          flexShrink: 0,
          paddingLeft: 10,
          display: 'flex',
          alignItems: 'center',
          backgroundColor: C.chrome,
        }}
      >
        <text style={{ color: C.muted, fontSize: 11 }}>{title}</text>
      </div>
    </div>
  )
}

render(<App />, {
  title: 'GPUIX WebView',
  width: 1100,
  height: 760,
})
