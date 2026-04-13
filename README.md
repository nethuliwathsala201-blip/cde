# SP MD BOT v2.0
WhatsApp Bot with AI Agent, Link Delete & Dashboard

## Features
- 🔗 Auto link delete (wa.me, chat.whatsapp.com, all URLs)
- 🤖 AI Agent mode (Claude, Gemini, GPT-4, DeepSeek)
- 💬 Normal mode with manual commands
- 📢 Group broadcast with delay control
- 🧠 Per-user AI memory
- 📊 Full web dashboard (localhost:3000)
- 🔐 Pairing code auth (no QR scan needed)

---

## Setup

### 1. Install dependencies
```bash
npm install
```

### 2. Configure `config.json`
```json
{
  "bot": {
    "ownerNumber": "94XXXXXXXXX",   // Your number (no + no spaces)
    "phoneNumber": "94XXXXXXXXX"    // Same number for pairing
  },
  "dashboard": {
    "port": 3000,
    "password": "your-dashboard-password"
  },
  "ai": {
    "apiKeys": {
      "anthropic": "sk-ant-...",
      "google": "AIza...",
      "openai": "sk-..."
    }
  }
}
```

### 3. Start the bot
```bash
npm start
```

### 4. Enter pairing code
- Open WhatsApp → Linked Devices → Link a Device → Link with phone number
- Enter the 8-digit code shown in terminal

### 5. Open Dashboard
- Go to `http://localhost:3000`
- Login with your dashboard password

---

## AI Models Supported

| Provider   | Models                                           |
|------------|--------------------------------------------------|
| Anthropic  | claude-sonnet-4-20250514, claude-opus-4-20250514, claude-haiku-4-5 |
| Google     | gemini-2.5-pro, gemini-2.0-flash, gemini-1.5-pro |
| OpenAI     | gpt-4o, gpt-4o-mini, gpt-4-turbo               |
| DeepSeek   | deepseek-chat, deepseek-reasoner                |

Switch models from Dashboard → AI Config or use `!aimodel <name>` command.

---

## Commands

### Public
| Command | Description |
|---------|-------------|
| !ping | Bot status + latency |
| !help | Show all commands |
| !ask <q> | Ask AI a question |
| !info | Group/chat info |
| !sticker | Image to sticker (reply to image) |

### Admin
| Command | Description |
|---------|-------------|
| !ban @user | Ban + remove user |
| !kick @user | Remove user |
| !mute | Mute group (admins only) |
| !unmute | Unmute group |
| !warn @user | Warn user (3 warnings = ban) |
| !grouplink | Get group invite link |

### Owner Only
| Command | Description |
|---------|-------------|
| !broadcast <msg> | Send to all configured groups |
| !aimode on/off | Toggle AI agent mode |
| !aiprompt <text> | Set AI system prompt/persona |
| !aimodel <name> | Change AI model |
| !linkdel on/off | Toggle link delete |

---

## Deployment on Render

1. Push to GitHub
2. Create new Web Service on Render
3. Build command: `npm install`
4. Start command: `npm start`
5. Add environment variables (optional - or use config.json)

## Deployment on Replit

1. Upload files to Replit
2. Run `npm install` in Shell
3. Click Run
4. Use the Replit URL for dashboard

---

## File Structure
```
sp-md-bot/
├── index.js              ← Bot entry point
├── config.json           ← All settings
├── package.json
├── handlers/
│   ├── linkDelete.js     ← Link detection + delete
│   ├── commands.js       ← All command handlers
│   ├── aiAgent.js        ← Multi-model AI handler
│   ├── broadcast.js      ← Group broadcast
│   └── dashboard.js      ← Web dashboard backend
└── dashboard/
    └── index.html        ← Dashboard UI
```

---

Made with ❤️ — SP MD BOT v2.0
