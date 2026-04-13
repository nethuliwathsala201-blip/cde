const express = require('express')
const http = require('http')
const { Server } = require('socket.io')
const cors = require('cors')
const path = require('path')
const fs = require('fs')

const app = express()
const server = http.createServer(app)
const io = new Server(server, { cors: { origin: '*' } })

app.use(cors())
app.use(express.json())
app.use(express.static(path.join(__dirname, '../dashboard')))

let botInstance = null
const logs = []

// ── Helpers ────────────────────────────────────────────────────

function getConfig() {
  return JSON.parse(fs.readFileSync(path.join(__dirname, '../config.json'), 'utf8'))
}

function saveConfig(cfg) {
  fs.writeFileSync(path.join(__dirname, '../config.json'), JSON.stringify(cfg, null, 2))
}

function emitLog(type, message) {
  const entry = { type, message, time: new Date().toLocaleTimeString('en-US', { hour12: false }) }
  logs.unshift(entry)
  if (logs.length > 200) logs.pop()
  io.emit('log', entry)
  console.log(`[${type.toUpperCase()}] ${message}`)
}

function updateBotInstance(sock) {
  botInstance = sock
}

// ── Auth middleware (simple password) ─────────────────────────

function authMiddleware(req, res, next) {
  const cfg = getConfig()
  const token = req.headers['x-dashboard-token'] || req.query.token
  if (token !== cfg.dashboard.password) {
    return res.status(401).json({ error: 'Unauthorized' })
  }
  next()
}

// ── REST API ───────────────────────────────────────────────────

// Login
app.post('/api/login', (req, res) => {
  const cfg = getConfig()
  const { password } = req.body
  if (password === cfg.dashboard.password) {
    res.json({ success: true, token: password })
  } else {
    res.status(401).json({ error: 'Wrong password' })
  }
})

// Get config
app.get('/api/config', authMiddleware, (req, res) => {
  res.json(getConfig())
})

// Update config section
app.post('/api/config', authMiddleware, (req, res) => {
  try {
    const cfg = getConfig()
    const { section, data } = req.body
    if (section) {
      cfg[section] = { ...cfg[section], ...data }
    } else {
      Object.assign(cfg, req.body)
    }
    saveConfig(cfg)
    emitLog('config', `Config updated: ${section || 'root'}`)
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Get bot status
app.get('/api/status', authMiddleware, (req, res) => {
  const cfg = getConfig()
  res.json({
    connected: botInstance !== null,
    aiEnabled: cfg.ai.enabled,
    aiModel: cfg.ai.model,
    linkDelete: cfg.groups.linkDelete.enabled
  })
})

// Get groups
app.get('/api/groups', authMiddleware, async (req, res) => {
  if (!botInstance) return res.json([])
  try {
    const groups = await botInstance.groupFetchAllParticipating()
    const list = Object.entries(groups).map(([id, meta]) => ({
      id,
      name: meta.subject,
      participants: meta.participants.length,
      desc: meta.desc || ''
    }))
    res.json(list)
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Send message to group
app.post('/api/send', authMiddleware, async (req, res) => {
  if (!botInstance) return res.status(503).json({ error: 'Bot not connected' })
  const { jid, message } = req.body
  try {
    await botInstance.sendMessage(jid, { text: message })
    emitLog('send', `Message sent to ${jid}`)
    res.json({ success: true })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// Broadcast
app.post('/api/broadcast', authMiddleware, async (req, res) => {
  if (!botInstance) return res.status(503).json({ error: 'Bot not connected' })
  const { message, groups } = req.body
  if (!message || !groups?.length) return res.status(400).json({ error: 'Missing message or groups' })

  const { broadcastMessage } = require('./broadcast')
  const results = await broadcastMessage(botInstance, message, groups)
  res.json(results)
})

// Get logs
app.get('/api/logs', authMiddleware, (req, res) => {
  res.json(logs.slice(0, 100))
})

// Toggle AI
app.post('/api/ai/toggle', authMiddleware, (req, res) => {
  const cfg = getConfig()
  cfg.ai.enabled = req.body.enabled
  saveConfig(cfg)
  emitLog('config', `AI mode: ${cfg.ai.enabled ? 'ON' : 'OFF'}`)
  res.json({ success: true, enabled: cfg.ai.enabled })
})

// Update AI config
app.post('/api/ai/config', authMiddleware, (req, res) => {
  const cfg = getConfig()
  const { model, systemPrompt, memoryEnabled, provider, respondInGroups, respondInDMs } = req.body
  if (model) cfg.ai.model = model
  if (systemPrompt !== undefined) cfg.ai.systemPrompt = systemPrompt
  if (memoryEnabled !== undefined) cfg.ai.memoryEnabled = memoryEnabled
  if (provider) cfg.ai.provider = provider
  if (respondInGroups !== undefined) cfg.ai.respondInGroups = respondInGroups
  if (respondInDMs !== undefined) cfg.ai.respondInDMs = respondInDMs
  saveConfig(cfg)
  emitLog('config', `AI config updated`)
  res.json({ success: true })
})

// Clear AI memory
app.post('/api/ai/clear-memory', authMiddleware, (req, res) => {
  const { clearAllMemory } = require('./aiAgent')
  clearAllMemory()
  emitLog('info', 'AI memory cleared')
  res.json({ success: true })
})

// ── Socket.IO ──────────────────────────────────────────────────

io.on('connection', (socket) => {
  // Send recent logs on connect
  socket.emit('logs', logs.slice(0, 50))

  socket.on('disconnect', () => {})
})

// ── Start server ───────────────────────────────────────────────

function startDashboard() {
  const cfg = getConfig()
  const port = cfg.dashboard.port || 3000
  server.listen(port, () => {
    console.log(`🌐 Dashboard running at http://localhost:${port}`)
  })
}

module.exports = { startDashboard, updateBotInstance, emitLog }
