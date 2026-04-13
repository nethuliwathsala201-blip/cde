const config = require('../config.json')
const fs = require('fs')
const { emitLog } = require('./dashboard')
const { broadcastMessage } = require('./broadcast')

// Track warnings per user
const warnings = new Map()

async function handleCommand(sock, msg, body, sender, isGroup, isOwner, store) {
  const prefix = config.bot.prefix
  const jid = msg.key.remoteJid
  const args = body.slice(prefix.length).trim().split(/ +/)
  const command = args.shift().toLowerCase()
  const text = args.join(' ')
  const senderNum = sender.split('@')[0]

  const reply = async (content) => {
    await sock.sendMessage(jid, {
      text: content,
      quoted: msg
    })
  }

  // ── Public Commands ─────────────────────────────────────────
  if (command === 'ping') {
    const latency = Date.now() - (msg.messageTimestamp * 1000)
    return reply(`🏓 Pong! ${latency}ms\n🤖 SP MD BOT v2.0 is alive!`)
  }

  if (command === 'help') {
    const aiStatus = config.ai.enabled ? `✅ ON (${config.ai.model})` : '❌ OFF'
    return reply(`╔══ *SP MD BOT Commands* ══╗

*Public:*
!ping - Bot status
!help - This menu
!ask <question> - Ask AI
!info - Group/chat info
!rules - Group rules
!sticker - Convert image to sticker

*Admin only:*
!ban @user - Ban user
!kick @user - Remove user
!mute - Mute group
!unmute - Unmute group
!warn @user - Warn user
!broadcast <msg> - Broadcast
!aimode on/off - Toggle AI
!aiprompt <text> - Set AI persona
!aimodel <model> - Change AI model
!linkdel on/off - Toggle link delete
!grouplink - Get group invite link

*Bot Info:*
🤖 AI Mode: ${aiStatus}
🔗 Link Delete: ${config.groups.linkDelete.enabled ? '✅ ON' : '❌ OFF'}
╚════════════════════════╝`)
  }

  if (command === 'ask') {
    if (!text) return reply('❌ Usage: !ask <your question>')
    // Temporarily force AI response
    const { getSingleAIResponse } = require('./aiAgent')
    const response = await getSingleAIResponse(text, sender)
    return reply(`🤖 *AI Response:*\n\n${response}`)
  }

  if (command === 'info') {
    if (isGroup) {
      try {
        const meta = await sock.groupMetadata(jid)
        const adminCount = meta.participants.filter(p => p.admin).length
        return reply(`📊 *Group Info*\n\n` +
          `Name: ${meta.subject}\n` +
          `ID: ${jid}\n` +
          `Members: ${meta.participants.length}\n` +
          `Admins: ${adminCount}\n` +
          `Description: ${meta.desc || 'None'}`)
      } catch (e) {
        return reply('❌ Could not get group info.')
      }
    } else {
      return reply(`📊 *Chat Info*\n\nNumber: ${senderNum}\nJID: ${jid}`)
    }
  }

  if (command === 'sticker') {
    const quoted = msg.message?.extendedTextMessage?.contextInfo?.quotedMessage
    if (!quoted?.imageMessage) return reply('❌ Reply to an image with !sticker')
    // Sticker conversion requires ffmpeg - placeholder
    return reply('🔧 Sticker feature: Install sharp + ffmpeg for this to work.')
  }

  // ── Admin Commands ───────────────────────────────────────────
  // Check admin status
  let isGroupAdmin = false
  if (isGroup) {
    try {
      const meta = await sock.groupMetadata(jid)
      const admins = meta.participants.filter(p => p.admin).map(p => p.id)
      isGroupAdmin = admins.includes(sender)
    } catch (e) {}
  }

  if (!isOwner && !isGroupAdmin) {
    if (['ban','kick','mute','unmute','warn','broadcast','aimode','aiprompt','aimodel','linkdel','grouplink'].includes(command)) {
      return reply('❌ Admin only command.')
    }
  }

  if (command === 'grouplink') {
    if (!isGroup) return reply('❌ Only works in groups.')
    try {
      const link = await sock.groupInviteCode(jid)
      return reply(`🔗 Group Invite Link:\nhttps://chat.whatsapp.com/${link}`)
    } catch (e) {
      return reply('❌ Could not get invite link. I need admin permissions.')
    }
  }

  if (command === 'mute') {
    try {
      await sock.groupSettingUpdate(jid, 'announcement')
      emitLog('info', `Group muted: ${jid}`)
      return reply('🔇 Group muted. Only admins can send messages.')
    } catch (e) {
      return reply('❌ I need admin permissions to mute.')
    }
  }

  if (command === 'unmute') {
    try {
      await sock.groupSettingUpdate(jid, 'not_announcement')
      emitLog('info', `Group unmuted: ${jid}`)
      return reply('🔊 Group unmuted. Everyone can send messages.')
    } catch (e) {
      return reply('❌ I need admin permissions to unmute.')
    }
  }

  if (command === 'kick') {
    if (!isGroup) return reply('❌ Only works in groups.')
    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
    if (!mentioned.length) return reply('❌ Mention a user: !kick @user')
    for (const user of mentioned) {
      try {
        await sock.groupParticipantsUpdate(jid, [user], 'remove')
        emitLog('info', `Kicked ${user.split('@')[0]} from ${jid}`)
      } catch (e) {
        await reply(`❌ Could not kick @${user.split('@')[0]}`)
      }
    }
    return reply(`✅ Kicked ${mentioned.length} user(s).`)
  }

  if (command === 'ban') {
    if (!isGroup) return reply('❌ Only works in groups.')
    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
    if (!mentioned.length) return reply('❌ Mention a user: !ban @user')
    for (const user of mentioned) {
      try {
        await sock.groupParticipantsUpdate(jid, [user], 'remove')
        emitLog('warn', `Banned ${user.split('@')[0]} from ${jid}`)
      } catch (e) {
        await reply(`❌ Could not ban @${user.split('@')[0]}`)
      }
    }
    return reply(`🚫 Banned ${mentioned.length} user(s).`)
  }

  if (command === 'warn') {
    if (!isGroup) return reply('❌ Only works in groups.')
    const mentioned = msg.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
    if (!mentioned.length) return reply('❌ Mention a user: !warn @user')
    for (const user of mentioned) {
      const key = `${jid}:${user}`
      const count = (warnings.get(key) || 0) + 1
      warnings.set(key, count)
      emitLog('warn', `Warning ${count}/3 for ${user.split('@')[0]}`)
      if (count >= 3) {
        await sock.groupParticipantsUpdate(jid, [user], 'remove')
        warnings.delete(key)
        await reply(`🚫 @${user.split('@')[0]} has been removed after 3 warnings.`, { mentions: [user] })
      } else {
        await sock.sendMessage(jid, {
          text: `⚠️ Warning ${count}/3 for @${user.split('@')[0]}. Next violation = ban.`,
          mentions: [user]
        })
      }
    }
    return
  }

  // Owner-only commands
  if (!isOwner) {
    if (['aimode','aiprompt','aimodel','linkdel','broadcast'].includes(command)) {
      return reply('❌ Owner only command.')
    }
  }

  if (command === 'aimode') {
    const val = args[0]?.toLowerCase()
    if (val === 'on') {
      config.ai.enabled = true
      fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
      emitLog('info', 'AI mode enabled')
      return reply(`✅ AI Mode ON\nModel: ${config.ai.model}`)
    } else if (val === 'off') {
      config.ai.enabled = false
      fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
      emitLog('info', 'AI mode disabled')
      return reply('❌ AI Mode OFF')
    }
    return reply(`🤖 AI Mode: ${config.ai.enabled ? 'ON' : 'OFF'}\nUsage: !aimode on/off`)
  }

  if (command === 'aiprompt') {
    if (!text) return reply('❌ Usage: !aiprompt <your system prompt>')
    config.ai.systemPrompt = text
    fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
    emitLog('info', 'AI system prompt updated')
    return reply(`✅ AI persona updated!\n\n"${text.substring(0, 100)}..."`)
  }

  if (command === 'aimodel') {
    const modelMap = {
      'claude': 'claude-sonnet-4-20250514',
      'claude-opus': 'claude-opus-4-20250514',
      'claude-haiku': 'claude-haiku-4-5',
      'gemini': 'gemini-2.0-flash',
      'gemini-pro': 'gemini-2.5-pro',
      'gpt4': 'gpt-4o',
      'gpt4mini': 'gpt-4o-mini',
      'deepseek': 'deepseek-chat'
    }
    const model = modelMap[args[0]?.toLowerCase()] || args[0]
    if (!model) {
      return reply(`Available models:\n${Object.keys(modelMap).map(k => `• ${k} → ${modelMap[k]}`).join('\n')}`)
    }
    config.ai.model = model
    // Auto-detect provider
    if (model.startsWith('claude')) config.ai.provider = 'anthropic'
    else if (model.startsWith('gemini')) config.ai.provider = 'google'
    else if (model.startsWith('gpt')) config.ai.provider = 'openai'
    else config.ai.provider = 'openai' // deepseek uses openai compat
    fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
    emitLog('info', `AI model changed to ${model}`)
    return reply(`✅ AI model changed to: ${model}`)
  }

  if (command === 'linkdel') {
    const val = args[0]?.toLowerCase()
    if (val === 'on') {
      config.groups.linkDelete.enabled = true
      fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
      return reply('✅ Link delete enabled.')
    } else if (val === 'off') {
      config.groups.linkDelete.enabled = false
      fs.writeFileSync('./config.json', JSON.stringify(config, null, 2))
      return reply('❌ Link delete disabled.')
    }
    return reply(`🔗 Link Delete: ${config.groups.linkDelete.enabled ? 'ON' : 'OFF'}\nUsage: !linkdel on/off`)
  }

  if (command === 'broadcast') {
    if (!text) return reply('❌ Usage: !broadcast <message>')
    const groups = config.broadcast.targetGroups
    if (!groups.length) return reply('❌ No target groups configured. Set them in config.json or dashboard.')
    reply(`📢 Broadcasting to ${groups.length} groups...`)
    const results = await broadcastMessage(sock, text, groups)
    return reply(`✅ Broadcast complete!\n✅ Success: ${results.success}\n❌ Failed: ${results.failed}`)
  }
}

module.exports = { handleCommand }
