/** The mission's page, kept in a shadow root so its styles and the game's stay apart. */
export const OVERLAY = `<style>
  :host { color-scheme: dark; --paper: #ece4d3; --dim: #b3ab9b; --amber: #e8b04f; --red: #dd6a52; }
  * { box-sizing: border-box; }
  :host { position: fixed; inset: 0; z-index: 100000; display: block; overflow: hidden; background: #10171f; color: var(--paper); font: 16px/1.5 ui-sans-serif, system-ui, sans-serif; }
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; }
  [hidden] { display: none !important; }
  #hud { position: fixed; inset: 0; pointer-events: none; text-shadow: 0 1px 3px #000c; }
  #objective { position: absolute; top: 24px; left: 28px; max-width: 360px; font-weight: 600; font-size: 17px; }
  #objective small { display: block; font-weight: 400; color: var(--dim); font-size: 14px; }
  #friends { position: absolute; top: 24px; right: 28px; text-align: right; font-size: 14px; }
  #friends div.bad { color: var(--red); font-weight: 600; }
  #marker { position: absolute; left: 0; top: 0; color: var(--amber); font-size: 13px; text-align: center; white-space: nowrap; }
  #marker::before { content: ''; display: block; width: 10px; height: 10px; margin: 0 auto 4px; background: var(--amber); transform: rotate(45deg); }
  #cross { position: absolute; left: 50%; top: 50%; width: 5px; height: 5px; margin: -2.5px; border-radius: 50%; background: #fffc; box-shadow: 0 0 3px #000; }
  #cross.aim { width: 26px; height: 26px; margin: -13px; background: none; border: 1.5px solid #fffb; }
  #threat { position: absolute; left: 50%; top: 50%; width: 0; height: 0; }
  #threat i { position: absolute; left: -26px; top: -150px; width: 52px; height: 9px; border-radius: 5px; background: #0008; overflow: hidden; }
  #threat b { display: block; height: 100%; background: var(--amber); }
  #threat.sure b { background: var(--red); }
  #prompt { position: absolute; left: 50%; top: 62%; transform: translateX(-50%); font-weight: 600; text-align: center; }
  #prompt kbd, .keys kbd { font: 600 13px ui-monospace, monospace; padding: 2px 7px; border: 1px solid #fff7; border-radius: 4px; background: #0007; }
  #bar { height: 5px; margin-top: 8px; border-radius: 3px; background: #0008; } #bar b { display: block; height: 100%; border-radius: 3px; background: var(--paper); }
  #line { position: absolute; left: 50%; bottom: 92px; transform: translateX(-50%); width: min(620px, 86vw); text-align: center; font-size: 18px; }
  #line b { color: var(--amber); }
  #state { position: absolute; left: 28px; bottom: 26px; font-size: 14px; color: var(--dim); }
  #state strong { color: var(--paper); font-size: 16px; }
  #ammo { position: absolute; right: 28px; bottom: 26px; font-size: 14px; color: var(--dim); text-align: right; font-variant-numeric: tabular-nums; }
  #ammo strong { color: var(--paper); font-size: 20px; }
  #hurt { position: absolute; inset: 0; box-shadow: inset 0 0 160px 30px #a02515; opacity: 0; }
  .screen { position: fixed; inset: 0; display: grid; place-items: center; background: #0c1219d9; overflow: auto; padding: 24px; }
  .screen > div { max-width: 640px; }
  h1 { font: 600 40px/1.1 Georgia, serif; margin: 0 0 14px; text-wrap: balance; }
  p { margin: 0 0 14px; } .note { color: var(--dim); font-size: 14px; } a { color: var(--amber); }
  .keys { display: grid; grid-template-columns: auto 1fr auto 1fr; gap: 7px 12px; margin: 18px 0 22px; font-size: 14px; align-items: center; }
  button { font: 600 16px inherit; font-family: inherit; padding: 11px 22px; border: 0; border-radius: 6px; background: var(--amber); color: #20160a; cursor: pointer; }
  button:hover { background: #f3c26a; } button:focus-visible { outline: 3px solid #fff; outline-offset: 2px; }
  @media (max-width: 600px) { .keys { grid-template-columns: auto 1fr; } h1 { font-size: 30px; } }
  button.quiet { background: #0000; color: var(--paper); border: 1px solid #fff6; margin-left: 10px; } button.quiet:hover { background: #fff2; }
</style>
<canvas id="view"></canvas>
<div id="hud" hidden>
  <div id="hurt"></div>
  <div id="objective"></div><div id="friends"></div><div id="marker"></div>
  <div id="cross"></div><div id="threat"><i><b></b></i></div>
  <div id="prompt"><span></span><div id="bar"><b></b></div></div>
  <div id="line" aria-live="polite"></div>
  <div id="state"></div><div id="ammo"></div>
</div>
<div class="screen" id="screen"><div id="card"></div></div>`;
