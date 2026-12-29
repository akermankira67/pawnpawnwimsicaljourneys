const { app, BrowserWindow, Menu, session } = require('electron')
const path = require('node:path')

// Папка данных прежняя, чтобы сохранённые партии и настройки не потерялись после переименования.
app.setPath('userData', path.join(app.getPath('appData'), 'Rokada'))

// Второе окно на том же компьютере — это второй игрок со своими данными.
if (!app.requestSingleInstanceLock()) app.setPath('userData', app.getPath('userData') + '-2')

app.whenReady().then(() => {
  Menu.setApplicationMenu(null)
  // Игре нужно только копирование в буфер обмена.
  const allowed = p => p === 'clipboard-sanitized-write'
  session.defaultSession.setPermissionRequestHandler((_, p, done) => done(allowed(p)))
  session.defaultSession.setPermissionCheckHandler((_, p) => allowed(p))
  const win = new BrowserWindow({
    width: 1240, height: 840, minWidth: 900, minHeight: 620, show: false,
    backgroundColor: '#131824', title: 'PawnPawn Whimsical Journeys', icon: path.join(__dirname, 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false }
  })
  win.once('ready-to-show', () => win.show())
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.loadFile(path.join(__dirname, '../dist/index.html'))
})
app.on('window-all-closed', () => app.quit())
