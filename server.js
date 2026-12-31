
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static("public"));

const rooms = new Map();


function cleanName(name, fallback = "Visitante") {
    if (typeof name !== "string") return fallback;

    const cleaned = name
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .trim()
        .slice(0, 24);

    return cleaned || fallback;
}

function cleanRoomName(name) {
    if (typeof name !== "string") {
        return "Sala de compartilhamento";
    }

    const cleaned = name
        .replace(/[\u0000-\u001F\u007F]/g, "")
        .trim()
        .slice(0, 40);

    return cleaned || "Sala de compartilhamento";
}


function updateViewerList(roomId) {
    const room = rooms.get(roomId);
    if (!room) return;

    const participants = [
        {
            id: room.hostId,
            name: room.hostName,
            role: "host"
        },

        ...[...room.viewers.entries()].map(([id, name]) => ({
            id,
            name,
            role: "viewer"
        }))
    ];

    io.to(roomId).emit("viewer-list", participants);
}

io.on("connection", (socket) => {
    console.log("Conectado:", socket.id);


    socket.on("create-room", ({ name, roomName } = {}) => {
        if (socket.data.roomId) return;

        let roomId;

        do {
            roomId = crypto.randomInt(100000, 1000000).toString();
        } while (rooms.has(roomId));

        const hostName = cleanName(name);
        const customRoomName = cleanRoomName(roomName);

        rooms.set(roomId, {
            hostId: socket.id,
            hostName,
            roomName: customRoomName,
            viewers: new Map()
        });

        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.role = "host";
        socket.data.name = hostName;

        socket.emit("room-created", {
            roomId,
            roomName: customRoomName,
            hostName
        });

        updateViewerList(roomId);
    });


    socket.on("join-room", ({ roomId, name } = {}) => {
        if (socket.data.roomId) return;

        roomId = String(roomId || "");
        const room = rooms.get(roomId);

        if (!room || room.hostId === socket.id) {
            socket.emit("room-error", "Sala não encontrada.");
            return;
        }

        const userName = cleanName(name);

        room.viewers.set(socket.id, userName);

        socket.join(roomId);
        socket.data.roomId = roomId;
        socket.data.role = "viewer";
        socket.data.name = userName;

        socket.emit("room-joined", {
            roomId,
            roomName: room.roomName,
            hostName: room.hostName
        });

        io.to(room.hostId).emit("viewer-joined", {
            viewerId: socket.id
        });

        updateViewerList(roomId);
    });

    socket.on("signal", ({ target, payload } = {}) => {
        const roomId = socket.data.roomId;
        if (!roomId || !target || !payload) return;

        const room = rooms.get(roomId);
        if (!room) return;

        const isHost = socket.id === room.hostId;
        const isViewer = room.viewers.has(socket.id);

        if (
            (isHost && room.viewers.has(target)) ||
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
            room.viewers.delete(socket.id);

            io.to(room.hostId).emit("viewer-left", {
                viewerId: socket.id
            });

            updateViewerList(roomId);
        }

        console.log("Desconectado:", socket.id);
    });
});

server.listen(3000, () => {
    console.log("ScreenShare: http://localhost:3000");
});
