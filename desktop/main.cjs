const { app, BrowserWindow, dialog, session, shell, Menu } = require('electron')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const local = pathToFileURL(path.join(__dirname, 'app', 'Folio.html')).href
const servers = new WeakMap()

function open(target = local) {
  const localNotes = target === local
  const origin = new URL(target).origin
  const win = new BrowserWindow({
    title: 'Folio',
    width: 1180,
    height: 820,
    minWidth: 360,
    minHeight: 450,
    backgroundColor: '#f8f8f6',
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false },
  })
  const view = win.webContents
  view.setUserAgent(view.getUserAgent() + ' FolioDesktop/' + app.getVersion())
  if (!localNotes) servers.set(view, origin)
  function external(url) {
    const link = new URL(url)
    if (!['https:', 'http:', 'mailto:'].includes(link.protocol)) return
    dialog
      .showMessageBox(win, {
        message: 'Open this link outside Folio?',
        detail: link.href,
        buttons: ['Cancel', 'Open'],
        defaultId: 0,
        cancelId: 0,
      })
      .then(({ response }) => {
        if (response === 1) void shell.openExternal(link.href)
      })
  }
  view.setWindowOpenHandler(({ url }) => {
    external(url)
    return { action: 'deny' }
  })
  view.on('will-navigate', (event, url) => {
    const dest = new URL(url)
    if (!localNotes && dest.origin === origin) return
    if (localNotes && dest.href === local) return
    event.preventDefault()
    if (localNotes && dest.protocol === 'https:' && dest.hash === '#folio-connect') open(dest.origin + '/')
    else external(url)
  })
  view.on('will-redirect', (event, url) => {
    if (localNotes || new URL(url).origin !== origin) event.preventDefault()
  })
  view.on('will-prevent-unload', (event) => {
    const choice = dialog.showMessageBoxSync(win, {
      message: 'Leave without saving pending edits?',
      buttons: ['Stay', 'Leave'],
      cancelId: 0,
    })
    if (choice === 1) event.preventDefault()
  })
  win.loadURL(target).catch(() => {
    if (!win.isDestroyed())
      dialog.showErrorBox('Unable to open Folio', 'Check your server address and network connection.')
  })
  return win
}
app.whenReady().then(() => {
  const ses = session.defaultSession
  ses.setPermissionCheckHandler(
    (view, permission, origin) => permission === 'media' && !!view && servers.get(view) === origin,
  )
  ses.setPermissionRequestHandler((view, permission, respond, details) => {
    const origin = servers.get(view)
    if (
      !origin ||
      permission !== 'media' ||
      !details.isMainFrame ||
      new URL(details.requestingUrl).origin !== origin ||
      details.mediaTypes?.length !== 1 ||
      details.mediaTypes[0] !== 'audio'
    )
      return respond(false)
    dialog
      .showMessageBox(BrowserWindow.fromWebContents(view), {
        message: 'Allow microphone for dictation?',
        detail: origin,
        buttons: ['Cancel', 'Allow'],
        defaultId: 0,
        cancelId: 0,
      })
      .then(({ response }) => respond(response === 1))
  })
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { label: 'File', submenu: [{ role: 'close' }, { role: 'quit' }] },
      { role: 'editMenu' },
      {
        label: 'View',
        submenu: [
          { role: 'reload' },
          { role: 'resetZoom' },
          { role: 'zoomIn' },
          { role: 'zoomOut' },
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]),
  )
  open()
  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) open()
  })
})
app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
