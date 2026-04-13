const {
  default: makeWASocket,
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  makeInMemoryStore,
  jidDecode,
  proto,
  getContentType
} = require('@whiskeysockets/baileys')
const pino = require('pino')
const readline = require('readline')
const fs = require('fs')
const path = require('path')

const config = require('./config.json')
const { handleLinkDelete } = require('./handlers/linkDelete')
const { handleCommand } = require('./handlers/commands')
const { handleAI } = require('./handlers/aiAgent')
const { startDashboard, updateBotInstance, emitLog } = require('./handlers/dashboard')

const store = makeInMemoryStore({ logger: pino().child({ level: 'silent', stream: 'store' }) })

let botSocket = null
let retryCount = 0
const MAX_RETRIES = 5

async function connectBot() {
  const { state, saveCreds } = await useMultiFileAuthState('auth_info_baileys')
  const { version } = await fetchLatestBaileysVersion()

  const sock = makeWASocket({
    version,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false,
    auth: state,
    browser: ['SP MD BOT', 'Chrome', '1.0.0'],
    connectTimeoutMs: 60000,
    defaultQueryTimeoutMs: 0,
    keepAliveIntervalMs: 10000,
    generateHighQualityLinkPreview: true,
    syncFullHistory: false
  })

  store.bind(sock.ev)
  botSocket = sock
  updateBotInstance(sock)

  // Pairing code if not registered
  if (!sock.authState.creds.registered && config.bot.pairingCode) {
    const phone = config.bot.phoneNumber.replace(/[^0-9]/g, '')
    setTimeout(async () => {
      try {
        const code = await sock.requestPairingCode(phone)
        console.log('\n╔══════════════════════════════╗')
        console.log('║    SP MD BOT - PAIRING CODE   ║')
        console.log('╠══════════════════════════════╣')
        console.log(`║  Code: ${code.match(/.{1,4}/g).join('-').padEnd(22)} ║`)
        console.log('╚══════════════════════════════╝\n')
        emitLog('info', `Pairing code generated: ${code}`)
      } catch (err) {
        console.error('Pairing code error:', err)
      }
    }, 3000)
  }

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update

    if (qr) {
      console.log('\nScan this QR code or use pairing code:')
      require('qrcode-terminal').generate(qr, { small: true })
    }

    if (connection === 'close') {
      const reason = new Error(lastDisconnect?.error)?.message
      const statusCode = lastDisconnect?.error?.output?.statusCode

      console.log(`Connection closed. Reason: ${reason}, Status: ${statusCode}`)
      emitLog('warn', `Connection closed: ${reason}`)

      const shouldReconnect = statusCode !== DisconnectReason.loggedOut

      if (shouldReconnect && retryCount < MAX_RETRIES) {
        retryCount++
        const delay = Math.min(1000 * Math.pow(2, retryCount), 30000)
        console.log(`Reconnecting in ${delay / 1000}s... (attempt ${retryCount}/${MAX_RETRIES})`)
        setTimeout(connectBot, delay)
      } else if (statusCode === DisconnectReason.loggedOut) {
        console.log('Logged out. Delete auth_info_baileys folder and restart.')
        emitLog('error', 'Bot logged out!')
        process.exit(1)
      }
    }

    if (connection === 'open') {
      retryCount = 0
      console.log('\n✅ SP MD BOT connected successfully!')
      emitLog('success', 'Bot connected to WhatsApp!')
      console.log(`🤖 AI Mode: ${config.ai.enabled ? 'ON (' + config.ai.model + ')' : 'OFF'}`)
      console.log(`🔗 Link Delete: ${config.groups.linkDelete.enabled ? 'ON' : 'OFF'}`)
      console.log(`🌐 Dashboard: http://localhost:${config.dashboard.port}`)
    }
  })

  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify') return

    for (const msg of messages) {
      try {
        if (!msg.message) continue
        if (msg.key.fromMe) continue

        const jid = msg.key.remoteJid
        const isGroup = jid.endsWith('@g.us')
        const sender = isGroup ? msg.key.participant : jid
        const senderNum = sender?.split('@')[0]
        const isOwner = senderNum === config.bot.ownerNumber.replace(/[^0-9]/g, '')

        const msgType = getContentType(msg.message)
        const body = msg.message?.conversation
          || msg.message?.extendedTextMessage?.text
          || msg.message?.imageMessage?.caption
          || msg.message?.videoMessage?.caption
          || ''

        const isCommand = body.startsWith(config.bot.prefix)

        // Link protection in groups
        if (isGroup && config.groups.linkDelete.enabled) {
          const deleted = await handleLinkDelete(sock, msg, body, sender, isOwner)
          if (deleted) continue
        }

        // Command handler
        if (isCommand) {
          await handleCommand(sock, msg, body, sender, isGroup, isOwner, store)
          continue
        }

        // AI Agent handler
        if (config.ai.enabled) {
          await handleAI(sock, msg, body, sender, isGroup, jid)
        }

      } catch (err) {
        console.error('Message handler error:', err)
        emitLog('error', `Message handler error: ${err.message}`)
      }
    }
  })

  sock.ev.on('group-participants.update', async ({ id, participants, action }) => {
    if (action === 'add' && config.groups.welcome.enabled) {
      for (const participant of participants) {
        const name = participant.split('@')[0]
        const welcomeMsg = config.groups.welcome.message.replace('{name}', `@${name}`)
        await sock.sendMessage(id, {
          text: welcomeMsg,
          mentions: [participant]
        })
        emitLog('info', `Welcomed new member in ${id}`)
      }
    }
  })

  return sock
}

// Start dashboard server
startDashboard()

// Start bot
connectBot().catch(err => {
  console.error('Fatal error starting bot:', err)
  process.exit(1)
})

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down SP MD BOT...')
  if (botSocket) botSocket.end()
  process.exit(0)
})
