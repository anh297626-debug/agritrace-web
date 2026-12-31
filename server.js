import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const ALLOWED_STATIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/style.css', 'style.css'],
  ['/script.js', 'script.js'],
  ['/firebase-auth.js', 'firebase-auth.js'],
  ['/firebase-applet-config.json', 'firebase-applet-config.json'],
  ['/manifest.json', 'manifest.json'],
  ['/sw.js', 'sw.js'],
  ['/src/assets/images/login_mekong_rice_1798680916755.jpg', 'src/assets/images/login_mekong_rice_1798680916755.jpg'],
]);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok' });
});

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return next();
  }
  const fileName = ALLOWED_STATIC_FILES.get(req.path);
  if (!fileName) {
    return next();
  }
  const filePath = path.join(__dirname, fileName);
  if (fileName === 'sw.js') {
    res.setHeader('Service-Worker-Allowed', '/');
  }
  res.sendFile(filePath);
});

app.get('*', (req, res) => {
  if (req.path.includes('.')) {
    return res.status(404).send('Not found');
  }
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(`AgriTrace AI server listening on http://${HOST}:${PORT}`);
});
