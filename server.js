const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();

io.on("connection", (socket) => {
  console.log("Conectado:", socket.id);

  socket.on("create-room", () => {
    if (socket.data.roomId) return;

    let roomId;

    do {
      roomId = crypto.randomInt(100000, 1000000).toString();
    } while (rooms.has(roomId));

    rooms.set(roomId, {
      hostId: socket.id
    });

    socket.join(roomId);
    socket.data.roomId = roomId;
    socket.data.role = "host";

    socket.emit("room-created", roomId);
  });

  socket.on("join-room", (roomId) => {
    if (socket.data.roomId) return;

    const room = rooms.get(String(roomId));

    if (!room || room.hostId === socket.id) {
      socket.emit("room-error", "Sala não encontrada.");
      return;
    }

    socket.join(String(roomId));
    socket.data.roomId = String(roomId);
    socket.data.role = "viewer";

    socket.emit("room-joined", String(roomId));

    io.to(room.hostId).emit("viewer-joined", {
      viewerId: socket.id
    });
  });

  socket.on("signal", ({ target, payload }) => {
    const roomId = socket.data.roomId;

    if (!roomId || !target || !payload) return;

    const room = rooms.get(roomId);

    if (!room) return;

    const isHost = socket.id === room.hostId;
    const isViewer = socket.data.role === "viewer";

    if (
      (isHost && io.sockets.sockets.get(target)?.data.roomId === roomId) ||
      (isViewer && target === room.hostId)
    ) {
      io.to(target).emit("signal", {
        from: socket.id,
        payload
      });
    }
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    if (!roomId) return;

    const room = rooms.get(roomId);
    if (!room) return;

    if (room.hostId === socket.id) {
      rooms.delete(roomId);
      io.to(roomId).emit("host-disconnected");
    } else {
      io.to(room.hostId).emit("viewer-left", {
        viewerId: socket.id
      });
    }

    console.log("Desconectado:", socket.id);
  });
});

server.listen(3000, () => {
  console.log("ScreenShare: http://localhost:3000");
});
