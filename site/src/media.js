// Every screenshot and video on the landing page. The files live in docs/img/ and are copied to the site as-is,
// so refreshing one is just replacing the file (keep the name, or change it here). Update width/height if the
// new image has a different size, so the page doesn't jump while it loads.

export const hero = {
  src: 'img/hero.webp',
  width: 1800,
  height: 1125,
  alt: 'Spritecrew chat with a teammate called Octo, showing an approval card for creating a GitHub issue with Approve, Always allow and Deny buttons',
};

export const demo = {
  src: 'img/demo.mp4',
  poster: 'img/demo-poster.jpg',
  width: 1280,
  height: 720,
  title: 'The whole crew in 43 seconds',
  blurb: 'Hire from the marketplace, approve a write to GitHub, run a group chat, schedule a routine and roll back a checkpoint.',
};

export const gallery = [
  {
    src: 'img/approval.webp',
    width: 1400,
    height: 875,
    alt: 'An approved GitHub request with a link to the new issue',
    title: 'Approved, with a link.',
    caption: 'The request ran from the desk through the Connector; the bot never saw the token.',
  },
  {
    src: 'img/connectors.webp',
    width: 1400,
    height: 875,
    alt: 'The Add a connector catalog',
    title: 'Connectors.',
    caption: 'GitHub, Slack, Kagi, OpenRouter or any HTTPS API, locked to the approval desk when you add them.',
  },
  {
    src: 'img/group-chat.webp',
    width: 1400,
    height: 860,
    alt: 'A group chat with several teammates',
    title: 'Group chats.',
    caption: '@mention teammates and they take turns, each working on its own Sprite.',
  },
  {
    src: 'img/routine.webp',
    width: 1400,
    height: 860,
    alt: 'A routine added from chat after approval',
    title: 'Routines from chat.',
    caption: '"Every day at 9" becomes a scheduled run that keeps going with your laptop closed.',
  },
  {
    src: 'img/marketplace.webp',
    width: 1400,
    height: 875,
    alt: 'The marketplace of teammate templates',
    title: 'Open marketplace.',
    caption: 'Twelve built-in teammates as plain JSON templates. Share yours with a PR or host a registry.',
  },
  {
    src: 'img/terminal.webp',
    width: 1400,
    height: 875,
    alt: "A terminal on a teammate's Sprite",
    title: 'A real shell.',
    caption: 'Every teammate has a Terminal tab straight onto its Sprite.',
  },
  {
    src: 'img/settings.webp',
    width: 1400,
    height: 875,
    alt: 'Teammate settings panel with profile and color',
    title: 'Teammate settings.',
    caption: 'Role, color, connector access, always-allow rules, routines and memory.',
  },
  {
    src: 'img/desktop.webp',
    width: 1400,
    height: 875,
    alt: "Taking control of a teammate's desktop",
    title: 'An optional desktop.',
    caption: "Watch or take control of a browser running on the bot's Sprite.",
  },
];

export const phone = {
  src: 'img/phone.webp',
  width: 600,
  height: 1022,
  alt: "Spritecrew on a phone, showing a teammate's thread",
};
