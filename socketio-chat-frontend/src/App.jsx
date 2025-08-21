import React, { useEffect, useRef, useState } from 'react'
import { io } from 'socket.io-client'

const DEFAULT_URL = import.meta.env.VITE_WS_URL || `${location.protocol}//${location.hostname}:8080`;

function useSocket(url) {
  const socketRef = useRef();
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const s = io(url, { autoConnect: true });
    socketRef.current = s;

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));

    return () => s.disconnect();
  }, [url]);

  return {
    connected,
    socket: socketRef
  }
}

export default function App() {
  const { connected, socket } = useSocket(DEFAULT_URL);
  const [room, setRoom] = useState(localStorage.getItem('room') || '');
  const [username, setUsername] = useState(localStorage.getItem('username') || '');
  const [joined, setJoined] = useState(false);

  const [members, setMembers] = useState([]);
  const [messages, setMessages] = useState({ room: [] });
  const [selectedPrivate, setSelectedPrivate] = useState(null);
  const [text, setText] = useState('');
  const [typing, setTyping] = useState({});
  const chatRef = useRef();

  useEffect(() => {
    const s = socket.current;
    if (!s) return;
    s.on('joined', ({ room, members }) => { setJoined(true); setMembers(members || []); });
    s.on('room_users', ({ room, members }) => { setMembers(members || []); });
    s.on('system', (msg) => {
      setMessages(prev => ({ ...prev, room: [...(prev.room||[]), { type: 'system', text: msg.subtype === 'user_joined' ? (msg.username + ' joined') : (msg.username + ' left'), ts: msg.ts }] }));
      setMembers(msg.members || []);
    });
    s.on('chat', (msg) => {
      setMessages(prev => ({ ...prev, room: [...(prev.room||[]), msg] }));
    });
    s.on('private_message', (msg) => {
      const key = 'private:' + (msg.from === username ? msg.to : msg.from);
      setMessages(prev => ({ ...prev, [key]: [...(prev[key]||[]), msg] }));
    });
    s.on('typing', ({ username: who, isTyping, to }) => {
      if (to) {
        setTyping(prev => ({ ...prev, [who]: isTyping }));
        setTimeout(() => setTyping(prev => { const cp = {...prev}; delete cp[who]; return cp; }), 2000);
      } else {
        setTyping(prev => ({ ...prev, [who]: isTyping }));
        setTimeout(() => setTyping(prev => { const cp = {...prev}; delete cp[who]; return cp; }), 2000);
      }
    });

    return () => {
      if (!s) return;
      s.off('joined'); s.off('room_users'); s.off('system'); s.off('chat'); s.off('private_message'); s.off('typing');
    }
  }, [socket, username]);

  useEffect(() => { chatRef.current?.scrollTo(0, chatRef.current.scrollHeight); }, [messages, selectedPrivate]);

  function handleJoin(e) {
    e?.preventDefault?.();
    if (!room || !username) return;
    localStorage.setItem('room', room); localStorage.setItem('username', username);
    const s = socket.current;
    s.emit('join', { room, username });
  }

  function sendMessage() {
    const t = text.trim(); if (!t) return;
    const s = socket.current;
    if (selectedPrivate) {
      s.emit('private_message', { to: selectedPrivate, text: t });
      const key = 'private:' + selectedPrivate;
      const msg = { type: 'private_message', id: Math.random().toString(36).slice(2,9), from: username, to: selectedPrivate, text: t, ts: Date.now() };
      setMessages(prev => ({ ...prev, [key]: [...(prev[key]||[]), msg] }));
    } else {
      s.emit('chat', { text: t });
      const msg = { type: 'chat', id: Math.random().toString(36).slice(2,9), room, username, text: t, ts: Date.now() };
      setMessages(prev => ({ ...prev, room: [...(prev.room||[]), msg] }));
    }
    setText('');
    socket.current.emit('typing', { isTyping: false, to: selectedPrivate || null });
  }

  function onInputChange(v) {
    setText(v);
    socket.current.emit('typing', { isTyping: true, to: selectedPrivate || null });
  }

  const displayedMessages = selectedPrivate ? (messages['private:' + selectedPrivate] || []) : (messages.room || []);
  const othersTyping = Object.keys(typing).filter(u => u !== username);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="header">
          <div>
            <div className="title">SocketIO Chat</div>
            <div className="subtitle">Private + Room chat</div>
          </div>
          <div style={{ fontSize: 12, color: connected ? '#00a884' : '#8696a0' }}>{connected ? 'online' : 'offline'}</div>
        </div>

        <form className="room-form" onSubmit={handleJoin}>
          <div>
            <input placeholder="Room ID (e.g., pharmacy-101)" value={room} onChange={(e)=>setRoom(e.target.value)} />
            <input placeholder="Display name (e.g., Alice)" value={username} onChange={(e)=>setUsername(e.target.value)} />
            <button disabled={!connected || !room || !username}>{joined ? 'Re-Join' : 'Join'}</button>
          </div>
        </form>

        <div style={{ padding: 12, fontSize: 13, color: '#8696a0' }}>Participants</div>
        <div className="members">
          {members.map((m) => (
            <div key={m} className="member" onClick={() => setSelectedPrivate(m === username ? null : m)}>
              <div className="avatar">{m.slice(0,1).toUpperCase()}</div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <div>{m}</div>
                  {selectedPrivate === m && <div className="privateBadge">Private</div>}
                </div>
              </div>
            </div>
          ))}
        </div>

      </aside>

      <main className="main">
        <div className="header">
          <div>
            <div className="title">{selectedPrivate ? ('Chat with ' + selectedPrivate) : (room || 'No room joined')}</div>
            <div className="subtitle">{selectedPrivate ? 'Private conversation' : `${members.length} online`}</div>
          </div>
        </div>

        <div className="chat" ref={chatRef}>
          {displayedMessages.map((m, i) => {
            if (m.type === 'system') {
              return <div key={i} style={{ textAlign:'center', opacity:.7 }}>— {m.text} —</div>
            }
            const me = (m.username === username) || (m.from === username);
            const author = m.username || m.from;
            return (
              <div key={m.id || i} className={`msg ${me ? 'me' : 'other'}`}>
                {!me && <div className="username">{author}</div>}
                <div>{m.text}</div>
                <div className="meta"><span>{new Date(m.ts).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}</span></div>
              </div>
            )
          })}
        </div>

        <div style={{ padding: 8, color: '#8696a0', fontSize: 13 }}>{othersTyping.length ? (othersTyping.join(', ') + ' typing...') : ''}</div>

        <div className="composer">
          <input placeholder={joined ? 'Type a message' : 'Join a room to chat...'} value={text} onChange={(e)=>onInputChange(e.target.value)} disabled={!joined} onKeyDown={(e)=>{ if (e.key === 'Enter') { e.preventDefault(); sendMessage(); } }} />
          <button disabled={!joined || !text.trim()} onClick={sendMessage}>Send</button>
        </div>
      </main>
    </div>
  )
}
