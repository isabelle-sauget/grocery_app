import webpush from 'web-push';
import fs from 'fs';
import { getUsersWithExpiringItems, getSubscriptionsByUserName, removeSubscriptionByEndpoint } from './db.js';

// cheia VAPID este stampila care dovedeste ca notificarea vine de la serverul meu
const V = JSON.parse(fs.readFileSync('./server/vapid.json','utf8'));
webpush.setVapidDetails('mailto:admin@example.com', V.publicKey, V.privateKey);

(async () => {
  const users = getUsersWithExpiringItems(3);
  console.log('users to notify:', users);
  for (const u of users) {
    const subs = getSubscriptionsByUserName(u.name);
    for (const s of subs) {
      try {
        const subscription = JSON.parse(s.sub_json);
        await webpush.sendNotification(subscription, JSON.stringify({ title: 'Fridge Alert', body: `You have ${u.count} item${u.count>1?'s':''} expiring or expired.` }));
        console.log('sent to', s.endpoint);
      } catch (err) {
        console.error('send failed', s.endpoint, err && err.statusCode);
        try { removeSubscriptionByEndpoint(s.endpoint); console.log('removed bad subscription'); } catch(e){}
      }
    }
  }
  console.log('done');
})();
