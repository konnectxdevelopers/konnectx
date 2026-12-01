import { getConfig } from './config.js';
import { createDatabasePool } from './db.js';
import { createApp } from './app.js';
import { expirePendingCommerceOrders } from './commerce-routes.js';
import { processNotificationDeliveries } from './communication-service.js';
import { createNotificationEmailSender } from './mailer.js';

const config = getConfig();
const pool = createDatabasePool(config);
const app = createApp({ pool, config });
const sendNotificationEmail = createNotificationEmailSender(config.email);
let reservationSweepRunning = false;
let notificationSweepRunning = false;
let reservationSweepTimer;
let notificationSweepTimer;
async function sweepExpiredReservations() {
  if (reservationSweepRunning) return;
  reservationSweepRunning = true;
  try {
    const expiredCount = await expirePendingCommerceOrders(pool);
    if (expiredCount) {
      console.log(`Expired ${expiredCount} unpaid commerce order reservation(s).`);
    }
  } catch (error) {
    console.error('Commerce reservation expiry sweep failed.', {
      code: error.code || 'reservation_expiry_error',
    });
  } finally {
    reservationSweepRunning = false;
  }
}

async function sweepNotificationDeliveries() {
  if (notificationSweepRunning) return;
  notificationSweepRunning = true;
  try {
    await processNotificationDeliveries(pool, {
      sendNotificationEmail,
      pushConfig: {
        ...config.notifications,
      },
    });
  } catch (error) {
    console.error('Notification delivery sweep failed.', {
      code: error.code || 'notification_delivery_error',
    });
  } finally {
    notificationSweepRunning = false;
  }
}

const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`KonnectX API listening on port ${config.port}.`);
  pool.query('SELECT 1')
    .then(() => console.log('TiDB connection verified.'))
    .catch((error) => {
      console.error('Initial TiDB connection failed.', {
        code: error.code || 'database_error',
      });
    });
    reservationSweepTimer = setInterval(sweepExpiredReservations, 60 * 1000);
    reservationSweepTimer.unref();
    notificationSweepTimer = setInterval(sweepNotificationDeliveries, 30 * 1000);
    notificationSweepTimer.unref();
    void sweepExpiredReservations();
    void sweepNotificationDeliveries();
});

server.on('error', (error) => {
  console.error('KonnectX API server failed to start.', {
    code: error.code || 'server_error',
    message: error.code === 'EADDRINUSE'
      ? `Port ${config.port} is already in use.`
      : 'The API server could not start.',
  });
  process.exitCode = 1;
});

async function shutdown(signal) {
  console.log(`Received ${signal}; shutting down KonnectX API.`);
  if (reservationSweepTimer) clearInterval(reservationSweepTimer);
  if (notificationSweepTimer) clearInterval(notificationSweepTimer);
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
