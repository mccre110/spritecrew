// One-time setup for real mode:
//  1. creates the approval-desk Sprite
//  2. lists your Connectors
//  3. with --lock, points every Connector's access policy at the desk Sprite only,
//     so bot Sprites can never call the gateway themselves. This is required: a Connector
//     with no access policy denies every Sprite, so approved requests fail with 403 until you lock.
import { spritesBackend, DESK_LABEL } from './backends/sprites.js';

if (!process.env.SPRITES_TOKEN) {
  console.error('Set SPRITES_TOKEN in .env first.');
  process.exit(1);
}
const b = spritesBackend(process.env.SPRITES_TOKEN);
console.log(`Ensuring desk Sprite "${b.deskName}" (label ${DESK_LABEL})...`);
await b.init();
const conns = await b.connectors();
if (!conns.length) console.log('No Connectors yet. Add GitHub and Slack in the Sprites dashboard > Connectors, then re-run.');
for (const c of conns) console.log(`  ${c.provider.padEnd(12)} ${c.id}  policy=${JSON.stringify(c.policy || {})}`);
if (process.argv.includes('--lock')) {
  for (const c of conns) {
    await b.api(`/v1/oauth/connections/${c.id}`, { method: 'PUT', body: JSON.stringify({ access_policy: { sprite_labels: [DESK_LABEL] } }) });
    console.log(`  locked ${c.provider} to label ${DESK_LABEL}`);
  }
} else if (conns.length) {
  console.log('\nRe-run with --lock to let the desk Sprite (and only it) use these Connectors. Until then every call returns 403.');
}
