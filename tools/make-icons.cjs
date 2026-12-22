// Draws every icon file from the SVGs in apps/desktop/assets. Run it after changing one:
//
//   npx electron tools/make-icons.cjs

const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { app, BrowserWindow } = require('electron');

const assets = join(__dirname, '../apps/desktop/assets');
const icon = readFileSync(join(assets, 'icon.svg'), 'utf8');
const tray = readFileSync(join(assets, 'tray.svg'), 'utf8');

const files = [
  { name: 'icon.png', svg: icon, size: 1024 },
  // Mac icons leave a margin around the shape.
  { name: 'icon-mac.png', svg: icon.replace('viewBox="0 0 1024 1024"', 'viewBox="-75 -75 1174 1174"'), size: 1024 },
  // The system recolours these on a Mac, so only their shape counts.
  { name: 'trayTemplate.png', svg: tray, size: 18 },
  { name: 'trayTemplate@2x.png', svg: tray, size: 36 },
  { name: 'tray.png', svg: icon, size: 32 },
  { name: 'tray@2x.png', svg: icon, size: 64 },
];

app.commandLine.appendSwitch('force-device-scale-factor', '1');
// Closing one picture's window must not end the program.
app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  for (const { name, svg, size } of files) {
    const window = new BrowserWindow({ width: size, height: size, useContentSize: true, show: false, frame: false, transparent: true, webPreferences: { offscreen: true } });
    const page = `<body style="margin:0;background:transparent">${svg.replace('<svg', `<svg width="${size}" height="${size}" style="display:block"`)}`;
    await window.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(page)}`);
    await new Promise((done) => setTimeout(done, 250));
    const image = await window.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
    writeFileSync(join(assets, name), image.toPNG());
    console.log(name, image.getSize());
    window.destroy();
  }
  app.quit();
});
