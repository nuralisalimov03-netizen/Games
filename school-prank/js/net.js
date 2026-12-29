'use strict';

const Net = (() => {
  let peer = null;
  let hostConn = null;
  let isHost = false;
  let roomCode = '';
  const connections = new Set();
  const guests = new Map();
  let cb = {
    getState: () => ({}),
    onStates: () => {},
    onEvent: () => {},
    onStatus: () => {}
  };
  const LOAD_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';

  function configure(c) {
    cb = Object.assign(cb, c);
  }

  function myId() {
    return peer ? peer.id : null;
  }

  function getRoomCode() {
    return roomCode;
  }

  function status(t) {
    cb.onStatus(t);
  }

  function loadLib() {
    return new Promise((resolve, reject) => {
      if (window.Peer) return resolve();
      const s = document.createElement('script');
      s.src = LOAD_URL;
      s.onload = resolve;
      s.onerror = () => reject(new Error('Не загружается PeerJS. Нужен интернет.'));
      document.head.appendChild(s);
    });
  }

  function createPeer(id) {
    return new Promise((resolve, reject) => {
      loadLib().then(() => {
        peer = id ? new Peer(id) : new Peer();
        const to = setTimeout(() => reject(new Error('Сервер PeerJS не отвечает')), 15000);
        peer.on('open', () => {
          clearTimeout(to);
          resolve();
        });
        peer.on('error', e => {
          clearTimeout(to);
          if (e.type === 'peer-unavailable') reject(new Error('Комната не найдена. Проверь код.'));
          else if (!peer.open) reject(new Error('Ошибка подключения: ' + e.type));
        });
      }).catch(reject);
    });
  }

  function makeCode() {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let s = '';
    for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
    return s;
  }

  function sendAll(msg, except) {
    for (const c of connections) {
      if (c !== except && c.open) c.send(msg);
    }
  }

  function broadcastStates() {
    if (!isHost || !peer || !peer.open) return;
    const arr = [Object.assign({ id: peer.id }, cb.getState())];
    for (const g of guests.values()) arr.push(Object.assign({ id: g.id }, g.state));
    cb.onStates(arr);
    sendAll({ t: 'states', arr });
  }

  function onHostConnection(conn) {
    connections.add(conn);
    conn.on('data', data => {
      if (data.t === 'p') {
        guests.set(data.id, { id: data.id, state: data, conn });
      } else if (data.t === 'ev') {
        cb.onEvent(data);
        sendAll({ t: 'ev', kind: data.kind, em: data.em, name: data.name }, conn);
      }
    });
    conn.on('close', () => {
      connections.delete(conn);
      for (const [id, g] of guests) {
        if (g.conn === conn) guests.delete(id);
      }
    });
  }

  async function host() {
    isHost = true;
    roomCode = makeCode();
    await createPeer('sp-school-' + roomCode + '-host');
    peer.on('connection', onHostConnection);
    status('Комната создана! Код: ' + roomCode);
    setInterval(broadcastStates, 100);
  }

  async function join(code) {
    isHost = false;
    roomCode = code.trim().toUpperCase();
    await createPeer();
    const conn = peer.connect('sp-school-' + roomCode + '-host', { reliable: true });
    hostConn = conn;
    await new Promise((resolve, reject) => {
      const to = setTimeout(() => reject(new Error('Нет ответа от комнаты')), 10000);
      conn.on('open', () => {
        clearTimeout(to);
        resolve();
      });
      conn.on('error', e => {
        clearTimeout(to);
        reject(new Error('Не подключился: ' + e.type));
      });
    });
    connections.add(conn);
    conn.on('data', data => {
      if (data.t === 'states') cb.onStates(data.arr);
      else if (data.t === 'ev') cb.onEvent(data);
    });
    conn.on('close', () => status('Соединение с комнатой потеряно'));
    status('Ты в комнате ' + roomCode);
    setInterval(() => {
      if (hostConn && hostConn.open) {
        hostConn.send(Object.assign({ t: 'p', id: peer.id }, cb.getState()));
      }
    }, 100);
  }

  function sendEvent(ev) {
    if (!peer || !peer.open) return;
    const msg = Object.assign({ id: peer.id, name: cb.getState().name || '' }, ev);
    if (isHost) {
      cb.onEvent(msg);
      sendAll(msg);
    } else if (hostConn && hostConn.open) {
      hostConn.send(msg);
    }
  }

  window.addEventListener('beforeunload', () => {
    if (peer) peer.destroy();
  });

  return { configure, host, join, sendEvent, myId, getRoomCode };
})();
