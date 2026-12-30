// Settings: calendar and to-do sign-ins, and which screens to use.
import { html, useEffect, useState, Icon } from './ui.js';

const { ask, send } = window.dayflock;
const Link = ({ to, children }) => html`<button class="plain" onClick=${() => send('link', to)}>${children}</button>`;

const GUIDES = {
  google: { name: 'Google Calendar', about: 'Shows your events. Dayflock only reads them.', secret: true, steps: [
    html`<${Link} to="https://console.cloud.google.com/auth/overview/personal">Open Personal mode<//> in Google Cloud. It’s free, and only your own Google account can use it.`,
    'Choose Desktop app, agree to the terms and press Continue.',
    'Press Download JSON straight away. Google shows the secret only once.',
    html`<${Link} to="https://console.cloud.google.com/apis/library/calendar-json.googleapis.com">Turn on the Calendar API<//> for the new project, then choose the file here.`] },
  todo: { name: 'Microsoft To Do', about: 'Shows your open tasks. Ticking one here ticks it there.', steps: [
    html`<${Link} to="https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade">Open App registrations<//> in Azure and press New registration. Microsoft asks for a free Azure account.`,
    'Under supported accounts, choose the one that includes personal Microsoft accounts.',
    html`Under Redirect URI choose <b>Mobile and desktop</b> and type <b>http://localhost</b>`,
    'Press Register, then copy the Application (client) ID here.'] },
};

function Source({ ctx, id }) {
  const guide = GUIDES[id];
  const now = ctx.live.outside[id] ?? {};
  const [open, setOpen] = useState(false);
  const [client, setClient] = useState({ id: '', secret: '' });
  const connect = (given) => ask('connect', { id, client: given }).then(() => setOpen(false), () => {});
  const save = (e) => { e.preventDefault(); connect({ id: client.id.trim(), secret: client.secret.trim() || undefined }); };
  // Google hands out the ID and secret as a file. Reading it here saves copying them by hand.
  const [bad, setBad] = useState('');
  const fromFile = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    let kept; try { kept = JSON.parse(await file.text()).installed; } catch {}
    if (!kept?.client_id) return setBad('That isn’t the file Google gives for a Desktop app.');
    setBad(''); connect({ id: kept.client_id, secret: kept.client_secret });
  };
  const when = now.at ? new Date(now.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : null;
  return html`<div class="source"><div class="source-top"><div><b>${guide.name}</b><span>${now.waiting ? 'Finish signing in in your browser' : now.error ? now.error : now.on ? `Connected${when ? `, last checked ${when}` : ''}` : guide.about}</span></div>
    ${now.on ? html`<button class="chip" onClick=${() => send('sync', id)}>Check now</button><button class="plain" onClick=${() => send('disconnect', id)}>Disconnect</button>`
    : now.ready && !open ? html`<button class="solid" onClick=${() => connect()}>${now.waiting ? 'Open it again' : 'Sign in'}</button><button class="plain" onClick=${() => setOpen(true)}>Change ID</button>`
      : html`<button class="chip" onClick=${() => setOpen(!open)}>${open ? 'Close' : 'Set up'}</button>`}</div>
    ${open && html`<ol>${guide.steps.map((s) => html`<li>${s}</li>`)}</ol>
      ${id === 'google' && html`<div class="settings-file"><label class="solid">Choose Google’s file<input type="file" accept=".json,application/json" onChange=${fromFile} /></label><span role="status">${bad || 'Or type them in:'}</span></div>`}
      <form class="settings-line" onSubmit=${save}><label>Client ID<input value=${client.id} onInput=${(e) => setClient({ ...client, id: e.target.value })} autocomplete="off" /></label>
      ${guide.secret && html`<label>Client secret<input type="password" value=${client.secret} onInput=${(e) => setClient({ ...client, secret: e.target.value })} autocomplete="off" /></label>`}
      <button class="solid" disabled=${!client.id.trim()}>Sign in</button></form>`}</div>`;
}

const MODELS = [['opus', 'Opus', 'The strongest. Best at understanding you and at real work in projects.'], ['sonnet', 'Sonnet', 'Quicker, still good.'], ['haiku', 'Haiku', 'Quickest, for simple things.']];

export function Settings({ ctx, close }) {
  const { settings } = ctx.state;
  const dual = settings.screens === 'auto';
  useEffect(() => { const esc = (e) => e.key === 'Escape' && close(); addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, []);
  return html`<div class="veil" onPointerDown=${(e) => e.target === e.currentTarget && close()}><div class="sheet settings" role="dialog" aria-label="Settings">
    <button class="slip-close" onClick=${close} aria-label="Close"><${Icon} name="close" /></button><h1>Settings</h1>
    <div class="settings-roll">
      <section><h2>Monitors</h2>
        <button class="switch-row" role="switch" aria-checked=${dual} onClick=${() => ctx.act({ type: 'settings', change: { screens: dual ? 'tall' : 'auto' } })}>
          <span><b>Use both monitors</b><span>${dual ? 'The planner on the wide one, your calendar on the vertical one.' : 'Everything on the vertical monitor. The wide one is free.'}</span></span><i class="switch"></i></button></section>
      <section><h2>Claude model</h2><div class="choices">${MODELS.map(([id, name, about]) => html`<button aria-pressed=${(settings.model ?? 'opus') === id} onClick=${() => ctx.act({ type: 'settings', change: { model: id } })}><b>${name}</b><span>${about}</span></button>`)}</div></section>
      <section><h2>Connectors</h2><${Source} ctx=${ctx} id="google" /><${Source} ctx=${ctx} id="todo" /></section></div>
  </div></div>`;
}
