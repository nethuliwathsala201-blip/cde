const {
    default: makeWASocket,
    useMultiFileAuthState,
    DisconnectReason,
    fetchLatestBaileysVersion
} = require("@whiskeysockets/baileys");
const { Boom } = require("@hapi/boom");
const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const path = require('path');
const pino = require('pino');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

let sock;
let autoSendInterval;
let botConfig = {
    targetGroups: "", 
    message: "සෑම පැය 2කට වරක් එන ස්වයංක්‍රීය පණිවිඩය",
    intervalHours: 2,
    antiLink: true
};

// Dashboard Route
app.get('/', (req, res) => {
    res.send(`
    <!DOCTYPE html>
    <html>
    <head>
        <title>WhatsApp Bot Dashboard</title>
        <script src="/socket.io/socket.io.js"></script>
        <style>
            body { font-family: sans-serif; background: #ece5dd; padding: 20px; display: flex; justify-content: center; }
            .card { background: white; padding: 25px; border-radius: 15px; box-shadow: 0 4px 15px rgba(0,0,0,0.1); width: 400px; }
            h2 { color: #075e54; text-align: center; }
            input, textarea, button { width: 100%; margin: 10px 0; padding: 12px; border-radius: 8px; border: 1px solid #ddd; box-sizing: border-box; }
            button { background: #25d366; color: white; border: none; cursor: pointer; font-weight: bold; font-size: 16px; }
            button:hover { background: #128c7e; }
            .status { font-weight: bold; text-align: center; padding: 5px; margin-bottom: 10px; border-radius: 5px; }
            .online { background: #dcf8c6; color: #075e54; }
            .offline { background: #ffebee; color: #c62828; }
        </style>
    </head>
    <body>
        <div class="card">
            <h2>WhatsApp Bot Control</h2>
            <div id="statusBox" class="status offline">Disconnected</div>
            <button onclick="startBot()">1. Connect WhatsApp</button>
            <hr>
            <label>Target Group IDs (Separate by comma)</label>
            <input type="text" id="groups" placeholder="12036304xxxx@g.us">
            <label>Message Content</label>
            <textarea id="msg" rows="4"></textarea>
            <label>Interval (Hours)</label>
            <input type="number" id="interval" step="0.1" value="2">
            <label><input type="checkbox" id="antiLink" checked> Anti-Link (Auto-Delete)</label>
            <button onclick="updateSettings()" style="background: #34b7f1;">2. Update & Start Task</button>
        </div>
        <script>
            const socket = io();
            function startBot() { socket.emit('startBot'); alert('Terminal එකේ QR එක බලන්න.'); }
            function updateSettings() {
                const data = {
                    targetGroups: document.getElementById('groups').value,
                    message: document.getElementById('msg').value,
                    intervalHours: parseFloat(document.getElementById('interval').value),
                    antiLink: document.getElementById('antiLink').checked
                };
                socket.emit('updateConfig', data);
                alert("Settings Updated!");
            }
            socket.on('status', (s) => {
                const sb = document.getElementById('statusBox');
                sb.innerText = s;
                sb.className = 'status ' + (s === 'Connected' ? 'online' : 'offline');
            });
        </script>
    </body>
    </html>
    `);
});

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('auth_info');
    const { version } = await fetchLatestBaileysVersion();

    sock = makeWASocket({
        version,
        auth: state,
        logger: pino({ level: 'silent' }),
        printQRInTerminal: true
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect } = update;
        if (connection === 'open') io.emit('status', 'Connected');
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect.error instanceof Boom)?.output?.statusCode !== DisconnectReason.loggedOut;
            if (shouldReconnect) startBot();
        }
    });

    sock.ev.on('messages.upsert', async (m) => {
        if (!botConfig.antiLink) return;
        const msg = m.messages[0];
        if (!msg.message || msg.key.fromMe) return;

        const from = msg.key.remoteJid;
        const body = msg.message.conversation || msg.message.extendedTextMessage?.text || "";
        
        // Links to block
        const linkPatterns = [
            /https?:\/\//gi, /wa\.me/gi, /t\.me/gi, /fb\.me/gi, /bit\.ly/gi,
            /instagram\.com/gi, /tiktok\.com/gi, /\.xyz/gi, /\.top/gi, /win free/gi,
            /gift/gi, /prize/gi, /scam/gi
        ];

        if (linkPatterns.some(pattern => pattern.test(body)) && from.endsWith('@g.us')) {
            try {
                const groupMetadata = await sock.groupMetadata(from);
                const admins = groupMetadata.participants.filter(p => p.admin).map(p => p.id);
                if (!admins.includes(msg.key.participant)) {
                    await sock.sendMessage(from, { delete: msg.key });
                }
            } catch (e) { console.log("Delete Error:", e); }
        }
    });
}

io.on('connection', (socket) => {
    socket.on('updateConfig', (data) => {
        botConfig = data;
        if (autoSendInterval) clearInterval(autoSendInterval);
        
        const groups = botConfig.targetGroups.split(',').map(g => g.trim());
        const msInterval = botConfig.intervalHours * 60 * 60 * 1000;

        autoSendInterval = setInterval(async () => {
            for (const group of groups) {
                if (group && sock) await sock.sendMessage(group, { text: botConfig.message });
            }
        }, msInterval);
    });

    socket.on('startBot', () => startBot());
});

// Replit Port Setup
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Web View available at port ${PORT}`);
});
