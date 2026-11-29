import { io } from 'socket.io-client';

// Detect appropriate socket URL:
// In development, window.location.hostname with port 3000 or same origin
const host = window.location.hostname;
const socketUrl = window.location.origin;

export const socket = io(socketUrl, {
  autoConnect: import.meta.env.MODE !== 'editor-preview',
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 10000,
  tryAllTransports: true,
  // Establish an ordinary HTTP connection before attempting a WebSocket upgrade.
  // If a school firewall blocks upgrades, the existing polling connection remains usable.
  transports: ['polling', 'websocket']
});

socket.on('connect', () => {
  console.log('[Socket] Connected to server with ID:', socket.id);
});

socket.on('disconnect', (reason) => {
  console.log('[Socket] Disconnected from server:', reason);
});

socket.on('connect_error', (error) => {
  console.warn('[Socket] Connection error:', error.message);
});

// Mobile browsers may suspend network connections while backgrounded. Resume an
// inactive connection when the tab is visible or a network becomes available.
if(import.meta.env.MODE !== 'editor-preview'){
 const resume=()=>{if(!socket.connected&&!socket.active)socket.connect();};
 window.addEventListener('online',resume);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume();});
}
