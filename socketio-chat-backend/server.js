import express from 'express';
import http from 'http';
import { Server } from 'socket.io';

const app = express();
app.use(express.json());
app.get('/health', (req, res) => res.json({ ok: true }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
  pingInterval: 25000,
  pingTimeout: 60000,
});

const PORT = process.env.PORT || 8080;

// username -> Set(socket.id)
const users = new Map();

function genId() { return Math.random().toString(36).slice(2, 9); }

function getRoomMembers(room) {
  const set = io.sockets.adapter.rooms.get(room);
  if (!set) return [];
  const names = [];
  for (const sid of set) {
    const s = io.sockets.sockets.get(sid);
    if (s && s.data && s.data.username) names.push(s.data.username);
  }
  return Array.from(new Set(names));
}

io.on('connection', (socket) => {
  console.log('socket connected', socket.id);

  socket.on('join', ({ room, username }) => {
    if (!room || !username) return;
    socket.data.username = username;
    socket.data.room = room;
    socket.join(room);

    if (!users.has(username)) users.set(username, new Set());
    users.get(username).add(socket.id);

    const members = getRoomMembers(room);
    io.to(room).emit('room_users', { room, members });
    socket.to(room).emit('system', { subtype: 'user_joined', username, members, ts: Date.now() });
    socket.emit('joined', { room, members });
  });

  socket.on('chat', ({ text }) => {
    const room = socket.data.room;
    const username = socket.data.username;
    if (!room || !username || !text) return;
    const msg = { type: 'chat', id: genId(), room, username, text: String(text).slice(0,4000), ts: Date.now() };
    io.to(room).emit('chat', msg);
  });

  socket.on('private_message', ({ to, text }) => {
    const from = socket.data.username;
    if (!from || !to || !text) return;
    const msg = { type: 'private_message', id: genId(), from, to, text: String(text).slice(0,4000), ts: Date.now() };
    const set = users.get(to);
    if (set) {
      for (const sid of set) {
        io.to(sid).emit('private_message', msg);
      }
    }
    socket.emit('private_message', msg);
  });

  socket.on('typing', ({ isTyping, to }) => {
    const username = socket.data.username;
    if (!username) return;
    if (to) {
      const set = users.get(to);
      if (set) {
        for (const sid of set) {
          io.to(sid).emit('typing', { username, isTyping, to });
        }
      }
    } else {
      const room = socket.data.room;
      if (room) {
        socket.to(room).emit('typing', { username, isTyping });
      }
    }
  });

  socket.on('disconnect', (reason) => {
    const username = socket.data.username;
    const room = socket.data.room;
    if (username) {
      const set = users.get(username);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) users.delete(username);
      }
    }
    if (room) {
      const members = getRoomMembers(room);
      socket.to(room).emit('room_users', { room, members });
      socket.to(room).emit('system', { subtype: 'user_left', username, members, ts: Date.now() });
    }
    console.log('socket disconnected', socket.id, reason);
  });

});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Socket.IO server listening on :${PORT}`);
});
