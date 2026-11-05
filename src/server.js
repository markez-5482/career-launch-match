import { config } from './config.js';
import { pool } from './db.js';
import { dbErrorHelp } from './dbErrors.js';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 20 || (major === 20 && minor < 12)) {
  console.error(`\n✖ Node.js ${process.versions.node} is too old. Career Launch Match needs 20.12 or newer.\n  → Run: bash install.sh   (installs Node.js 22)\n`);
  process.exit(1);
}
if (!config.secretKey) {
  console.warn('⚠ CLM_SECRET_KEY is not set. Run `npm run setup`. API keys can’t be saved in the database until it is.');
}

if (config.isProd) {
  // Settings that don't stop the site but quietly break emails and links on the live site
  if (/localhost/.test(config.publicUrl)) console.warn('⚠ PUBLIC_URL is not set. Email links will point to localhost. Set it to https://www.yourdomain.me');
  if (config.smtp.host && /@localhost>?$/.test(config.smtp.from)) console.warn('⚠ MAIL_FROM is not set. Your email service will refuse to send. Set it to Career Launch Match <no-reply@yourdomain.me>');
  if (!config.secretKey) console.warn('⚠ CLM_SECRET_KEY is not set on the live site. Saved API keys won’t work.');
}
const { createApp } = await import('./app.js');
const { startScheduler, stopScheduler } = await import('./services/scheduler.js');
const { migrate } = await import('../scripts/migrate.js');

try {
  await migrate(pool, { quiet: true }); // keep the database schema current on every start
} catch (err) {
  console.error(`\n✖ Can’t start: the database isn’t reachable (${err.code || ''} ${err.message}).\n  → ${dbErrorHelp(err)}\n`);
  process.exit(1);
}

const app = createApp();
const server = app.listen(config.port, (err) => {
  if (err) return; // Express 5 also calls this when starting fails; the error handler below explains it
  console.log(`\nCareer Launch Match is running → http://localhost:${config.port}  (${config.env})`);
  if (!/localhost/.test(config.publicUrl)) console.log(`Public address: ${config.publicUrl}`);
  if (!config.smtp.host) console.log('Email: development mode. Messages appear in Admin → Email outbox instead of being sent.');
  console.log('Press Ctrl+C to stop.\n');
  startScheduler();
});
server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\n✖ Port ${config.port} is already in use (the site may already be running in another terminal).\n  → Stop the other one with Ctrl+C, or start on another port:  PORT=3001 npm run dev\n`);
  } else console.error(err);
  process.exit(1);
});

const shutdown = () => {
  stopScheduler();
  server.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
