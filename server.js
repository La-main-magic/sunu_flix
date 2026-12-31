'use strict';
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const crypto = require('crypto');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: true }, maxHttpBufferSize: 1e6 });
const PORT = process.env.PORT || 3000;
const rooms = new Map();

// Tous les fichiers du site sont directement à la racine du projet.
app.use(express.static(__dirname));
app.get('/health', (_req, res) => res.json({ ok: true, service: 'Sunu Flix' }));
app.get('*', (req, res, next) => {
  if (req.path.startsWith('/socket.io/')) return next();
  res.sendFile(path.join(__dirname, 'index.html'));
});

function makeCode() { return crypto.randomBytes(3).toString('hex').toUpperCase(); }
function cleanName(value) {
  const name = String(value || 'Invité').replace(/[<>]/g, '').trim().slice(0, 22);
  return name || 'Invité';
}
function roomPeople(code) {
  const room = rooms.get(code);
  return room ? [...room.values()].map(({ id, name }) => ({ id, name })) : [];
}
function iceServers() {
  const list = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' }
  ];
  // TURN optionnel : à configurer dans Render pour les réseaux qui bloquent le P2P.
  if (process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    list.push({
      urls: process.env.TURN_URL.split(',').map(s => s.trim()).filter(Boolean),
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL
    });
  }
  return list;
}

io.on('connection', socket => {
  socket.on('create-room', (payload = {}, done = () => {}) => {
    let code;
    do { code = makeCode(); } while (rooms.has(code));
    rooms.set(code, new Map());
    joinRoom(code, payload.name, done);
  });

  socket.on('join-room', (payload = {}, done = () => {}) => {
    const code = String(payload.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const room = rooms.get(code);
    if (!room) return done({ ok: false, error: 'Salon introuvable. Vérifie le code ou le lien.' });
    if (room.size >= 8) return done({ ok: false, error: 'Ce salon est complet (8 personnes maximum).' });
    if (room.has(socket.id)) return done({ ok: false, error: 'Tu es déjà dans ce salon.' });
    joinRoom(code, payload.name, done);
  });

  function joinRoom(code, rawName, done) {
    const room = rooms.get(code);
    if (!room || room.size >= 8) return done({ ok: false, error: 'Impossible de rejoindre ce salon.' });
    const peers = roomPeople(code);
    const person = { id: socket.id, name: cleanName(rawName) };
    room.set(socket.id, person);
    socket.join(code);
    socket.data.roomCode = code;
    socket.data.displayName = person.name;
    done({ ok: true, code, self: person, peers, iceServers: iceServers() });
    socket.to(code).emit('participant-joined', person);
    io.to(code).emit('participants', roomPeople(code));
    socket.to(code).emit('system-message', { text: `${person.name} a rejoint le salon.` });
  }

  socket.on('signal', ({ to, data } = {}) => {
    const code = socket.data.roomCode;
    if (!code || !to || !data || !rooms.get(code)?.has(to)) return;
    io.to(to).emit('signal', { from: socket.id, data });
  });

  socket.on('chat-message', raw => {
    const code = socket.data.roomCode;
    if (!code || !rooms.has(code)) return;
    const text = String(raw || '').trim().slice(0, 500);
    if (!text) return;
    io.to(code).emit('chat-message', {
      id: socket.id, name: socket.data.displayName || 'Invité', text,
      time: new Date().toISOString()
    });
  });

  socket.on('disconnect', () => {
    const code = socket.data.roomCode;
    const room = code && rooms.get(code);
    if (!room) return;
    const person = room.get(socket.id);
    room.delete(socket.id);
    socket.to(code).emit('participant-left', { id: socket.id, name: person?.name || 'Un participant' });
    if (!room.size) rooms.delete(code);
    else {
      io.to(code).emit('participants', roomPeople(code));
      io.to(code).emit('system-message', { text: `${person?.name || 'Un participant'} a quitté le salon.` });
    }
  });
});

server.listen(PORT, '0.0.0.0', () => console.log(`Sunu Flix prêt sur le port ${PORT}`));
