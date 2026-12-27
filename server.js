const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

// Serve index.html from the same folder
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

let maleQueue = [];
let femaleQueue = [];
const activeRooms = new Map(); // socket.id -> { roomId, partnerId }

function removeFromQueues(socketId) {
  maleQueue = maleQueue.filter((s) => s.id !== socketId);
  femaleQueue = femaleQueue.filter((s) => s.id !== socketId);
}

function disconnectPartner(socket) {
  const roomData = activeRooms.get(socket.id);
  if (roomData) {
    const { roomId, partnerId } = roomData;
    socket.to(roomId).emit('partner_disconnected');
    socket.leave(roomId);
    const partnerSocket = io.sockets.sockets.get(partnerId);
    if (partnerSocket) {
      partnerSocket.leave(roomId);
    }
    activeRooms.delete(socket.id);
    activeRooms.delete(partnerId);
  }
}

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  // Matchmaking event
  socket.on('find_match', (gender) => {
    disconnectPartner(socket);
    removeFromQueues(socket.id);

    if (gender === 'male') {
      if (femaleQueue.length > 0) {
        const partner = femaleQueue.shift();
        pairUsers(socket, partner);
      } else {
        maleQueue.push(socket);
        socket.emit('waiting', 'Waiting for a girl to join...');
      }
    } else if (gender === 'female') {
      if (maleQueue.length > 0) {
        const partner = maleQueue.shift();
        pairUsers(socket, partner);
      } else {
        femaleQueue.push(socket);
        socket.emit('waiting', 'Waiting for a boy to join...');
      }
    }
  });

  // WebRTC Signaling
  socket.on('webrtc_offer', ({ roomId, offer }) => {
    socket.to(roomId).emit('webrtc_offer', { offer });
  });

  socket.on('webrtc_answer', ({ roomId, answer }) => {
    socket.to(roomId).emit('webrtc_answer', { answer });
  });

  socket.on('webrtc_ice_candidate', ({ roomId, candidate }) => {
    socket.to(roomId).emit('webrtc_ice_candidate', { candidate });
  });

  // Live Text Chat
  socket.on('send_message', ({ roomId, message }) => {
    socket.to(roomId).emit('receive_message', message);
  });

  // Stop / Leave current chat
  socket.on('stop_chat', () => {
    disconnectPartner(socket);
    removeFromQueues(socket.id);
  });

  // Cleanup on browser close/refresh
  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    disconnectPartner(socket);
    removeFromQueues(socket.id);
  });
});

function pairUsers(user1, user2) {
  const roomId = `${user1.id}_${user2.id}`;
  user1.join(roomId);
  user2.join(roomId);

  activeRooms.set(user1.id, { roomId, partnerId: user2.id });
  activeRooms.set(user2.id, { roomId, partnerId: user1.id });

  // user1 acts as the WebRTC caller (initiator)
  user1.emit('match_found', { roomId, initiator: true });
  user2.emit('match_found', { roomId, initiator: false });
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
