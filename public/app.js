const socket = io();

const topbar = document.getElementById("topbar");
const welcome = document.getElementById("welcome");
const home = document.getElementById("home");
const room = document.getElementById("room");
const video = document.getElementById("video");
const placeholder = document.getElementById("placeholder");

const createBtn = document.getElementById("createBtn");
const joinBtn = document.getElementById("joinBtn");
const shareBtn = document.getElementById("shareBtn");
const stopBtn = document.getElementById("stopBtn");
const leaveBtn = document.getElementById("leaveBtn");
const copyBtn = document.getElementById("copyBtn");

const roomInput = document.getElementById("roomInput");
const roomCode = document.getElementById("roomCode");
const roomTitle = document.getElementById("roomTitle");
const viewerCount = document.getElementById("viewerCount");
const message = document.getElementById("message");

const spectatorsList = document.getElementById("spectatorsList");
const spectatorBadge = document.getElementById("spectatorBadge");

const userNameInput = document.getElementById("userName");

const roomNameInput = document.getElementById("roomNameInput");
const hostNameDisplay = document.getElementById("hostNameDisplay");
const hostAvatar = document.getElementById("hostAvatar");

let role = null;
let currentRoom = null;
let screenStream = null;

const peers = new Map();
const viewers = new Set();

const rtcConfig = {
    iceServers: [
        { urls: "stun:stun.l.google.com:19302" }
    ]
};


function showRoom(id, userRole, customRoomName, hostName) {
    currentRoom = id;
    role = userRole;

    home.classList.add("hidden");
    topbar.classList.add("hidden");
    welcome.classList.add("hidden");
    
    room.classList.remove("hidden");

    roomCode.textContent = id;
    roomTitle.textContent = customRoomName;

    hostNameDisplay.textContent = hostName;
    hostAvatar.textContent = hostName.charAt(0).toUpperCase();

    shareBtn.classList.toggle("hidden", role !== "host");
    stopBtn.classList.add("hidden");

    updateViewerCount();
}


function getUserName() {
    const name = userNameInput.value.trim();

    if (!name) {
        alert("Digite seu nome antes de continuar.");
        userNameInput.focus();
        return null;
    }

    return name.slice(0, 24);
}


function renderSpectators(participants) {
    spectatorsList.replaceChildren();

    spectatorBadge.textContent = participants.length;

    viewers.clear();

    participants.forEach((participant) => {
        if (participant.role === "viewer") {
            viewers.add(participant.id);
        }

        const item = document.createElement("div");
        item.className = "spectator-item";

        const avatar = document.createElement("div");
        avatar.className = "spectator-avatar";
        avatar.textContent = participant.name.charAt(0).toUpperCase();

        const info = document.createElement("div");
        info.className = "spectator-info";

        const name = document.createElement("div");
        name.className = "spectator-name";
        name.textContent = participant.name;

        const status = document.createElement("div");
        status.className = "spectator-status";

        status.textContent = participant.role === "host"
            ? "Anfitrião da sala"
            : "Espectador conectado";

        const indicator = document.createElement("div");
        indicator.className = "spectator-indicator";

        info.append(name, status);
        item.append(avatar, info, indicator);

        spectatorsList.appendChild(item);
    });

    updateViewerCount(participants.length);
}

// Receber a lista atualizada do servidor
socket.on("viewer-list", (participants) => {
    renderSpectators(participants);
});

function updateViewerCount(count = viewers.size) {
    viewerCount.textContent =
        count + (count === 1
            ? " pessoa conectada"
            : " pessoas conectadas");
}

function showMessage(text) {
    message.textContent = text;
}

// Criar sala

createBtn.addEventListener("click", () => {
    const name = getUserName();
    if (!name) return;

    const customRoomName = roomNameInput.value.trim();

    socket.emit("create-room", {
        name,
        roomName: customRoomName
    });
});


// Entrar na sala
joinBtn.addEventListener("click", () => {
    const id = roomInput.value.trim();
    const name = getUserName();

    if (!name) return;

    if (!/^\d{6}$/.test(id)) {
        alert("Digite um código válido de 6 números.");
        return;
    }

    socket.emit("join-room", {
        roomId: id,
        name: name
    });
});

// Respostas do servidor
socket.on("room-created", ({ roomId, roomName, hostName }) => {
    showRoom(roomId, "host", roomName, hostName);
    showMessage("Sala criada! Agora inicie sua transmissão.");
});

socket.on("room-joined", ({ roomId, roomName, hostName }) => {
    showRoom(roomId, "viewer", roomName, hostName);
    showMessage("Conectado! Aguardando o anfitrião iniciar.");
});


socket.on("room-error", (text) => {
    alert(text);
});

// Copiar convite
copyBtn.addEventListener("click", async () => {
    const invite = `${location.origin}/?room=${currentRoom}`;

    try {
        await navigator.clipboard.writeText(invite);
        copyBtn.textContent = "Copiado!";
        setTimeout(() => copyBtn.textContent = "Copiar", 2000);
    } catch {
        showMessage("Não foi possível copiar o convite.");
    }
});

// Aguardar ICE para enviar a descrição completa
function waitForIce(pc) {
    if (pc.iceGatheringState === "complete") {
        return Promise.resolve();
    }

    return new Promise((resolve) => {
        function checkState() {
            if (pc.iceGatheringState === "complete") {
                pc.removeEventListener(
                    "icegatheringstatechange",
                    checkState
                );
                resolve();
            }
        }

        pc.addEventListener("icegatheringstatechange", checkState);
    });
}

// Criar conexão com um espectador
async function createPeer(viewerId) {
    if (!screenStream || peers.has(viewerId)) return;

    const pc = new RTCPeerConnection(rtcConfig);
    peers.set(viewerId, pc);

    screenStream.getTracks().forEach((track) => {
        pc.addTrack(track, screenStream);
    });

    try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await waitForIce(pc);

        socket.emit("signal", {
            target: viewerId,
            payload: {
                type: "offer",
                description: pc.localDescription
            }
        });
    } catch (error) {
        console.error("Erro ao criar oferta:", error);
        closePeer(viewerId);
    }
}

function closePeer(id) {
    const pc = peers.get(id);

    if (pc) {
        pc.close();
        peers.delete(id);
    }

    viewers.delete(id);
    updateViewerCount();
}

// Iniciar compartilhamento
shareBtn.addEventListener("click", async () => {
    try {
        screenStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true
        });

        video.srcObject = screenStream;
        placeholder.classList.add("hidden");

        shareBtn.classList.add("hidden");
        stopBtn.classList.remove("hidden");

        showMessage("Sua tela está sendo compartilhada.");

        screenStream.getVideoTracks()[0].addEventListener(
            "ended",
            stopSharing
        );

        for (const id of viewers) {
            await createPeer(id);
        }

    } catch (error) {
        console.error(error);

        showMessage(
            "Compartilhamento cancelado ou indisponível."
        );
    }
});

// Encerrar transmissão
function stopSharing() {
    if (!screenStream) return;

    for (const [id, pc] of peers) {
        socket.emit("signal", {
            target: id,
            payload: { type: "ended" }
        });

        pc.close();
    }

    peers.clear();

    screenStream.getTracks().forEach((track) => {
        track.stop();
    });

    screenStream = null;
    video.srcObject = null;

    placeholder.classList.remove("hidden");

    stopBtn.classList.add("hidden");
    shareBtn.classList.remove("hidden");

    showMessage("Transmissão encerrada.");
}

stopBtn.addEventListener("click", stopSharing);

//Novo Espectador
socket.on("viewer-joined", async ({ viewerId }) => {
    if (screenStream) {
        await createPeer(viewerId);
    }
});

//Espectador saiu
socket.on("viewer-left", ({ viewerId }) => {
    closePeer(viewerId);
});


// Receber sinalização WebRTC
socket.on("signal", async ({ from, payload }) => {
    try {
        // O anfitrião recebe a resposta do espectador
        if (role === "host") {
            if (payload.type === "answer") {
                const pc = peers.get(from);

                if (pc) {
                    await pc.setRemoteDescription(
                        new RTCSessionDescription(payload.description)
                    );
                }
            }

            return;
        }

        // O espectador recebe a oferta
        if (payload.type === "ended") {
            video.srcObject = null;
            placeholder.classList.remove("hidden");
            showMessage("A transmissão foi encerrada.");
            return;
        }

        if (payload.type !== "offer") return;

        // Fechar conexão anterior, se houver
        const old = peers.get(from);
        if (old) old.close();

        const pc = new RTCPeerConnection(rtcConfig);
        peers.set(from, pc);

        pc.ontrack = (event) => {
            video.srcObject = event.streams[0];
            placeholder.classList.add("hidden");
            showMessage("Assistindo à transmissão.");
        };

        pc.onconnectionstatechange = () => {
            if (
                pc.connectionState === "failed" ||
                pc.connectionState === "disconnected"
            ) {
                showMessage("Conexão interrompida.");
            }
        };

        await pc.setRemoteDescription(
            new RTCSessionDescription(payload.description)
        );

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await waitForIce(pc);

        socket.emit("signal", {
            target: from,
            payload: {
                type: "answer",
                description: pc.localDescription
            }
        });

    } catch (error) {
        console.error("Erro na conexão:", error);
        showMessage("Erro ao estabelecer a conexão.");
    }
});

// Anfitrião desconectou
socket.on("host-disconnected", () => {
    showMessage("O anfitrião encerrou a sala.");
    video.srcObject = null;
    placeholder.classList.remove("hidden");

    peers.forEach((pc) => pc.close());
    peers.clear();
});

// Sair da sala
leaveBtn.addEventListener("click", () => {
    if (screenStream) stopSharing();

    peers.forEach((pc) => pc.close());
    peers.clear();
    viewers.clear();

    socket.disconnect();
    location.reload();
});

// Entrar por link de convite
const params = new URLSearchParams(location.search);
const invitedRoom = params.get("room");

if (invitedRoom && /^\d{6}$/.test(invitedRoom)) {
    roomInput.value = invitedRoom;

    socket.on("connect", () => {
        if (userNameInput.value.trim()) {
            socket.emit("join-room", {
                roomId: invitedRoom,
                name: getUserName()
            });
        }
    });
}

// Minimizar e expandir lista de espectadores

const spectatorsPanel = document.getElementById("spectatorsPanel");
const spectatorsToggle = document.getElementById("spectatorsToggle");
const spectatorsToggleIcon = document.getElementById("spectatorsToggleIcon");

spectatorsToggle.addEventListener("click", () => {
    const collapsed = spectatorsPanel.classList.toggle("is-collapsed");

    spectatorsToggle.setAttribute(
        "aria-expanded",
        String(!collapsed)
    );

    spectatorsToggleIcon.textContent = collapsed ? "⌄" : "⌃";
});