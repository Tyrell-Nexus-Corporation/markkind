// Real headed browsers in an isolated display, including native permission UI.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
const args=process.argv.slice(2);
const modes = { '--update': 'tests/release-update.mjs', '--public': 'tests/public-source.mjs', '--preview': 'tests/direct-preview.mjs', '--web-preview': 'tests/web-preview.mjs', '--visual': 'tests/visual-r3.mjs' };
const entry = Object.hasOwn(modes, args[0]) ? modes[args.shift()] : 'tests/browsers.mjs';
const env={...process.env,HEADED:'1',MARKKIND_VIRTUAL_DISPLAY:'1',MOZ_ENABLE_WAYLAND:'0',WAYLAND_DISPLAY:''};
const chooser = entry === modes['--visual'] && ['r1','r2','r5c-front-matter','r5c-front-matter-candidate'].includes(args[0]);
// Keep native file and color choosers off the host bus and out of the user's settings.
const home = chooser ? mkdtempSync(join(tmpdir(), 'markkind-picker-home-')) : null;
try {
  if (home) {
    const runtime = join(home,'.run'); mkdirSync(runtime,{mode:0o700});
    Object.assign(env, {
    SE_CACHE_PATH: env.SE_CACHE_PATH || join(env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'selenium'),
    npm_config_cache: env.npm_config_cache || join(homedir(), '.npm'),
    HOME: home, XDG_CONFIG_HOME: join(home,'.config'), XDG_CACHE_HOME: join(home,'.cache'),
    XDG_DATA_HOME: join(home,'.local/share'), XDG_STATE_HOME: join(home,'.local/state'), XDG_RUNTIME_DIR: runtime,
    MARKKIND_PICKER_HOME: home,
    XDG_CURRENT_DESKTOP:'X-Generic', XDG_SESSION_TYPE:'x11', GTK_USE_PORTAL:'0', GDK_BACKEND:'x11'
    });
  }
  const result=spawnSync('xvfb-run',['-a','-s','-screen 0 1400x1200x24',...(chooser?['dbus-run-session','--']:[]),process.execPath,entry,...args],{stdio:'inherit',env});
  if(result.error) throw result.error;
  process.exitCode=result.status??1;
} finally { if(home) rmSync(home,{recursive:true,force:true}); }
