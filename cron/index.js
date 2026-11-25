// Runs every day at 20:00 Taiwan time (12:00 UTC) and sends the overdue reminder.
// Pages projects can't run on a schedule, so this small Worker shares the app's database and push code.
import { sendNightlyReminder } from '../lib/reminders.js';

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(
      sendNightlyReminder(env).then(
        (r) => console.log('nightly reminder', JSON.stringify(r)),
        (e) => console.error('nightly reminder failed', e)
      )
    );
  },
};
