'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const socket = io({ transports: ['websocket', 'polling'] });
  const state = { code: null, self: null, peers: new Map(), stream: null, iceServers: [] };
  const fallbackIce = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];
 const rtcConfig = {
    iceServers: [
        {
            urls: "stun:stun.l.google.com:19302"
        },
        {
            urls: "stun:stun1.l.google.com:19302"
        }
    ],
    iceCandidatePoolSize: 10,
    bundlePolicy: "max-bundle"
};

  function setStatus(text, kind = '') {
    $('connectionStatus').textContent = text;
    $('statusDot').className = `status-dot ${kind}`;
  }
  function error(text) { $('welcomeError').textContent = text || ''; }
  function safe(text) { return String(text).replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c])); }
  function systemMessage(text) {
    const node = document.createElement('div'); node.className = 'system-message'; node.textContent = text;
    $('chatMessages').appendChild(node); $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
  }
  function addMessage(name, text, time) {
    const box = $('chatMessages');
    box.querySelector('.chat-empty')?.remove();
    const node = document.createElement('div'); node.className = 'message';
    const stamp = new Date(time || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    node.innerHTML = `<strong>${safe(name)}</strong>${safe(text)}<time>${stamp}</time>`;
    box.appendChild(node); box.scrollTop = box.scrollHeight;
  }
  function renderPeople(list) {
    $('participantCount').textContent = list.length;
    $('participantsList').innerHTML = list.map(p => `<div class="person"><span class="avatar">${safe((p.name || '?').charAt(0).toUpperCase())}</span><span>${safe(p.name)}</span>${p.id === socket.id ? '<span class="you">TOI</span>' : ''}</div>`).join('');
  }
  function enterRoom(result) {
    state.code = result.code; state.self = result.self; state.iceServers = result.iceServers || [];
    $('welcome').classList.add('hidden'); $('room').classList.remove('hidden');
    $('roomCodeLabel').textContent = result.code;
    renderPeople([result.self, ...result.peers]);
    const url = new URL(location.href); url.searchParams.set('room', result.code); history.replaceState({}, '', url);
    setStatus('Salon connecté', 'good');
    $('diagnosticText').textContent = `Salon connecté. ${1 + result.peers.length} participant(s). ICE : ${state.iceServers.length} serveur(s). Un serveur TURN peut être requis sur certains réseaux.`;
    // Le nouvel arrivant initie les connexions avec les membres déjà présents.
    result.peers.forEach(p => createPeer(p.id, true));
  }
  function createPeer(id, initiator = false) {
    if (state.peers.has(id)) return state.peers.get(id);
    const pc = new RTCPeerConnection(rtcConfig());
    const videoTx = pc.addTransceiver('video', { direction: 'sendrecv' });
    const audioTx = pc.addTransceiver('audio', { direction: 'sendrecv' });
    const entry = { pc, videoSender: videoTx.sender, audioSender: audioTx.sender, remoteStream: new MediaStream(), makingOffer: false, pendingCandidates: [] };
    state.peers.set(id, entry);

   pc.ontrack = async (event) => {
    const remoteVideo = document.getElementById("remoteVideo");

    if (event.streams && event.streams[0]) {
        remoteVideo.srcObject = event.streams[0];
    } else {
        let stream = remoteVideo.srcObject;

        if (!stream) {
            stream = new MediaStream();
            remoteVideo.srcObject = stream;
        }

        if (!stream.getTracks().some(t => t.id === event.track.id)) {
            stream.addTrack(event.track);
        }
    }

    remoteVideo.muted = true;
    remoteVideo.autoplay = true;
    remoteVideo.playsInline = true;
    remoteVideo.style.display = "block";

    document.getElementById("emptyStage")?.classList.add("hidden");

    try {
        await remoteVideo.play();
    } catch (error) {
        console.error("Lecture distante impossible :", error);
    }
}; 
    pc.onicecandidate = event => {
      if (event.candidate) socket.emit('signal', { to: id, data: { candidate: event.candidate } });
    };
    pc.onconnectionstatechange = () => {
      const status = pc.connectionState;
      $('diagnosticText').textContent = `WebRTC : ${status} · ICE : ${pc.iceConnectionState}. Si la connexion échoue sur votre réseau, configure un TURN dans Render.`;
      if (status === 'connected') setStatus('Partage connecté', 'good');
      else if (status === 'failed') setStatus('Connexion impossible — TURN peut être nécessaire', 'bad');
      else if (status === 'disconnected') setStatus('Connexion interrompue…');
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed') setStatus('Réseau bloqué — serveur TURN nécessaire', 'bad');
    };
    if (state.stream) attachStream(entry);
    if (initiator) makeOffer(id, entry);
    return entry;
  }
  async function makeOffer(id, entry) {
    try {
      entry.makingOffer = true;
      await entry.pc.setLocalDescription(await entry.pc.createOffer());
      socket.emit('signal', { to: id, data: { description: entry.pc.localDescription } });
    } catch (e) { console.error('WebRTC offer:', e); }
    finally { entry.makingOffer = false; }
  }
  async function attachStream(entry) {
    if (!state.stream) return;
    try {
      await entry.videoSender.replaceTrack(state.stream.getVideoTracks()[0] || null);
      await entry.audioSender.replaceTrack(state.stream.getAudioTracks()[0] || null);
    } catch (e) { console.error('Impossible d’envoyer les pistes:', e); }
  }
  async function displayRemote(stream) {
    $('remoteVideo').srcObject = stream;
    $('remoteVideo').style.display = 'block';
    $('emptyStage').classList.add('hidden'); $('remoteLabel').classList.remove('hidden');
    try { await $('remoteVideo').play(); } catch (_) { setStatus('Clique sur la vidéo pour lancer la lecture'); }
  }
  function hideRemote() {
    $('remoteVideo').pause(); $('remoteVideo').srcObject = null; $('remoteVideo').style.display = 'none';
    $('remoteLabel').classList.add('hidden'); $('emptyStage').classList.remove('hidden');
  }
  async function stopShare() {
    if (!state.stream) return;
    const old = state.stream; state.stream = null;
    await Promise.all([...state.peers.values()].map(async entry => {
      try { await entry.videoSender.replaceTrack(null); await entry.audioSender.replaceTrack(null); } catch (e) { console.warn(e); }
    }));
    old.getTracks().forEach(track => track.stop());
    $('localPreview').srcObject = null; $('localPreview').style.display = 'none'; $('localLabel').classList.add('hidden');
    $('shareBtn').disabled = false; $('stopBtn').disabled = true; setStatus('Partage arrêté');
  }

  $('createBtn').addEventListener('click', () => {
    error(); if (!socket.connected) return error('Connexion au serveur en cours. Réessaie dans quelques secondes.');
    $('createBtn').disabled = true;
    socket.emit('create-room', { name: $('displayName').value }, result => {
      $('createBtn').disabled = false;
      if (!result?.ok) return error(result?.error || 'Impossible de créer le salon.');
      enterRoom(result);
    });
  });
  $('joinBtn').addEventListener('click', () => {
    error(); if (!socket.connected) return error('Connexion au serveur en cours. Réessaie dans quelques secondes.');
    $('joinBtn').disabled = true;
    socket.emit('join-room', { code: $('roomCode').value, name: $('displayName').value }, result => {
      $('joinBtn').disabled = false;
      if (!result?.ok) return error(result?.error || 'Impossible de rejoindre le salon.');
      enterRoom(result);
    });
  });
  $('roomCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  $('roomCode').addEventListener('keydown', e => { if (e.key === 'Enter') $('joinBtn').click(); });
  $('displayName').addEventListener('keydown', e => { if (e.key === 'Enter') $('createBtn').click(); });
  $('copyBtn').addEventListener('click', async () => {
    if (!state.code) return;
    const link = new URL(location.href); link.searchParams.set('room', state.code);
    try { await navigator.clipboard.writeText(link.href); $('copyBtn').textContent = 'Lien copié ✓'; }
    catch (_) { window.prompt('Copie ce lien pour inviter tes amis :', link.href); }
    setTimeout(() => { $('copyBtn').textContent = 'Copier le lien'; }, 1800);
  });
  $('shareBtn').addEventListener('click', async () => {
    if (!navigator.mediaDevices?.getDisplayMedia) return setStatus('Partage indisponible : ouvre le site en HTTPS avec Chrome ou Edge.', 'bad');
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 }, width: { ideal: 1920 }, height: { ideal: 1080 } },
        audio: true
      });
      state.stream = stream;
      $('localPreview').srcObject = stream; $('localPreview').style.display = 'block'; $('localLabel').classList.remove('hidden');
      await $('localPreview').play().catch(() => {});
      await Promise.all([...state.peers.values()].map(attachStream));
      $('shareBtn').disabled = true; $('stopBtn').disabled = false;
      setStatus('Partage lancé — connexion aux participants…', 'good');
      stream.getVideoTracks()[0].addEventListener('ended', stopShare, { once: true });
      if (!stream.getAudioTracks().length) $('diagnosticText').textContent = 'Écran partagé. Le navigateur ou la source choisie ne fournit pas de son. Choisis un onglet Chrome et active le partage audio si disponible.';
    } catch (e) {
      console.error('Capture écran:', e);
      if (e.name === 'NotAllowedError') setStatus('Partage annulé ou autorisation refusée.', 'bad');
      else setStatus(`Partage impossible : ${e.message || e.name}`, 'bad');
    }
  });
  $('stopBtn').addEventListener('click', stopShare);
  $('fullscreenBtn').addEventListener('click', async () => {
    try {
      if (!document.fullscreenElement) await $('stage').requestFullscreen();
      else await document.exitFullscreen();
    } catch (e) { console.warn('Plein écran indisponible:', e); }
  });
  $('chatForm').addEventListener('submit', e => {
    e.preventDefault(); const text = $('chatInput').value.trim();
    if (!text || !state.code) return;
    socket.emit('chat-message', text); $('chatInput').value = '';
  });
  $('leaveBtn').addEventListener('click', async () => { await stopShare(); location.href = location.pathname; });

  socket.on('participants', renderPeople);
  socket.on('system-message', msg => systemMessage(msg.text));
  socket.on('chat-message', msg => addMessage(msg.name, msg.text, msg.time));
  socket.on('participant-left', person => {
    const entry = state.peers.get(person.id);
    if (entry) { entry.pc.close(); state.peers.delete(person.id); }
    systemMessage(`${person.name} a quitté le salon.`);
    if (!state.peers.size && !$('remoteVideo').srcObject) setStatus('En attente des participants');
  });
  socket.on('signal', async ({ from, data }) => {
    const entry = createPeer(from, false); const pc = entry.pc;
    try {
      if (data.description) {
        const desc = data.description;
        // Seul le nouvel arrivant crée l'offre : cela évite les collisions classiques.
        await pc.setRemoteDescription(desc);
        if (desc.type === 'offer') {
          await pc.setLocalDescription(await pc.createAnswer());
          socket.emit('signal', { to: from, data: { description: pc.localDescription } });
        }
        for (const candidate of entry.pendingCandidates.splice(0)) await pc.addIceCandidate(candidate).catch(console.warn);
      } else if (data.candidate) {
        if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
        else entry.pendingCandidates.push(data.candidate);
      }
    } catch (e) { console.error('Signal WebRTC:', e); setStatus('Erreur de connexion média', 'bad'); }
  });
  socket.on('connect', () => { $('createBtn').disabled = false; $('joinBtn').disabled = false; error(''); });
  socket.on('disconnect', () => { if (state.code) setStatus('Connexion au serveur interrompue…', 'bad'); });
  socket.on('connect_error', e => { error('Connexion au serveur impossible. Recharge la page.'); console.error(e); });

  const invite = new URLSearchParams(location.search).get('room');
  if (invite) { $('roomCode').value = invite.toUpperCase().replace(/[^A-Z0-9]/g, ''); $('displayName').focus(); }
})();
