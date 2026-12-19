// Dev only (unpackaged, FOLIO_SHOT): scripted steps, screenshots and test hooks for the UI tests. Built as its own file and left out of the
// installers, so the distributed app carries none of it (#559).
export async function devShot(w, { app, fss, nativeTheme, shotNotes, picker, appBackend, setFailWrites }) {
  const steps = JSON.parse(fss.readFileSync(process.env.FOLIO_SHOT, 'utf8'));
  w.webContents.on('console-message', (e) => { const msg = e.message; if (/error|fail/i.test(String(msg))) console.log('console:', msg); });
  w.webContents.once('did-finish-load', async () => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    console.log('perf', JSON.stringify({ loadedMs: Math.round(process.uptime() * 1000) })); // process start to page loaded
    await wait(1500);
    for (const s of steps) {
      if (s.size) w.setContentSize(s.size[0], s.size[1]);
      if ('failWrites' in s) setFailWrites(!!s.failWrites);
      if (s.quit) app.quit(); // the same path as ⌘Q or the Quit menu item
      if (s.menu) w.webContents.send('menu:command', s.menu); // what a menu item (or its accelerator) sends
      if (s.notifications) console.log('js', JSON.stringify(shotNotes.map((n) => n.opts))); // the notifications shown (FOLIO_NO_OS_NOTIFY)
      if ('notifyClick' in s) {
        if (s.blur) {
          w.blur();
          w.minimize();
        }
        shotNotes.at(s.notifyClick)?.emit('click');
      }
      if (s.dark !== undefined) nativeTheme.themeSource = s.dark ? 'dark' : 'light';
      if (s.picker) {
        const pc = picker.contents();
        try {
          const v = pc ? await pc.executeJavaScript(s.picker) : null;
          if (s.log) console.log('js', JSON.stringify(v));
        } catch (e) {
          if (/disposed|destroyed/i.test(e.message)) {
            if (s.log) console.log('js', 'null');
          } else console.error('[folio-error] shot picker js', e.message);
        }
      } // (a choice closes the window under the script) drives the capture picker's own page (dev tests only); logs null when no picker is open
      if (s.click || s.keys) {
        // real mouse clicks and key presses through the debugger protocol (tests)
        const d = w.webContents.debugger;
        const mine = !d.isAttached();
        if (mine) d.attach('1.3'); // a profile step may own the session: leave it attached
        try {
          const MOD = { alt: 1, control: process.platform === 'darwin' ? 4 : 2, meta: 4, shift: 8 }; // 'Control' in a step is the shortcut key: Command on macOS
          if (s.click) {
            const [x, y, n = 1] = s.click;
            for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
              await d.sendCommand('Input.dispatchMouseEvent', {
                type,
                x,
                y,
                button: type === 'mouseMoved' ? 'none' : 'left',
                clickCount: type === 'mouseMoved' ? 0 : n,
              });
          }
          for (const k of s.keys || []) {
            // 'a', 'Enter', 'Control+t', 'Shift+Tab'
            const parts = String(k).split('+');
            const key = parts.pop() || '+';
            const mods = parts.map((m) => m.toLowerCase());
            const modifiers = mods.reduce((n, m) => n | (MOD[m] || 0), 0);
            const text = key.length === 1 && !mods.some((m) => m === 'control' || m === 'meta' || m === 'alt') ? key : key === 'Enter' ? '\r' : undefined;
            const code =
              key.length === 1
                ? /[a-z]/i.test(key)
                  ? `Key${key.toUpperCase()}`
                  : /\d/.test(key)
                    ? `Digit${key}`
                    : { ';': 'Semicolon', ':': 'Semicolon', '=': 'Equal', '-': 'Minus' }[key] || ''
                : key;
            const vk =
              key.length === 1
                ? { ';': 186, ':': 186, '=': 187, '-': 189 }[key] || key.toUpperCase().charCodeAt(0)
                : { Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, F2: 113, F4: 115 }[
                    key
                  ] || 0;
            const base = { modifiers, key, code, windowsVirtualKeyCode: vk };
            await d.sendCommand('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...base, text });
            await d.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
            await wait(60);
          }
        } finally {
          if (mine) {
            try {
              d.detach();
            } catch {
              /* already gone */
            }
          }
        } // a later profile step attaches it again
      }
      if (s.js) {
        try {
          const v = await w.webContents.executeJavaScript(s.js);
          if (s.log) console.log('js', JSON.stringify(v));
        } catch (e) {
          console.error('[folio-error] shot js', e.message);
        }
      }
      if (s.metrics) {
        // memory of every process, in MB (private bytes on Windows and macOS, working set on Linux)
        const m = app
          .getAppMetrics()
          .map((x) => ({ type: x.type, mb: Math.round((x.memory.privateBytes ?? x.memory.workingSetSize) / 1024), cpu: Math.round(x.cpu.percentCPUUsage) }));
        console.log('js', JSON.stringify({ metrics: m, totalMB: m.reduce((n, x) => n + x.mb, 0) }));
      }
      if (s.diskRemove) fss.rmSync(s.diskRemove, { recursive: true, force: true }); // (tests)
      if (s.diskWrite) fss.writeFileSync(s.diskWrite.path, s.diskWrite.text); // another program writes a file (tests)
      // wait, in the main process, for a file the test writes: the steps never run ahead of the test, even when a script
      // in the page fails or the page reloads (a wait inside executeJavaScript would end with the page)
      if (s.waitFile) {
        const end = Date.now() + (s.waitMs || 120000);
        while (!fss.existsSync(s.waitFile) && Date.now() < end) await wait(150);
        console.log('js', JSON.stringify(fss.existsSync(s.waitFile)));
      }
      if (s.profile === 'start') {
        w.webContents.debugger.attach('1.3');
        await w.webContents.debugger.sendCommand('Profiler.enable');
        await w.webContents.debugger.sendCommand('Profiler.setSamplingInterval', { interval: 200 });
        await w.webContents.debugger.sendCommand('Profiler.start');
      }
      if (s.profile === 'stop') {
        const { profile } = await w.webContents.debugger.sendCommand('Profiler.stop');
        w.webContents.debugger.detach();
        fss.writeFileSync(s.profileOut, JSON.stringify(profile));
        console.log('profile', s.profileOut);
      }
      if (s.tool) {
        try {
          const v = await appBackend.call(s.tool.name, s.tool.args, { client: s.tool.client || 'Claude Desktop' });
          if (s.log) console.log('js', JSON.stringify(v ?? null));
        } catch (e) {
          console.error('shot tool', e.message);
          if (s.log) console.log('js', JSON.stringify(`ERR ${e.message}`));
        }
      }
      // `until`: poll a page expression and go on as soon as it is truthy, `wait` being then only the most to wait (tests
      // that wait on conditions instead of fixed times run as fast as the machine allows and still pass when it is slow)
      if (s.until) {
        const end = Date.now() + (s.wait ?? 10000);
        let ok = false;
        while (!ok && Date.now() < end) {
          try {
            ok = !!(await w.webContents.executeJavaScript(s.until));
          } catch {
            /* page busy or reloading: try again */
          }
          if (!ok) await wait(40);
        }
        if (!ok) console.error('[folio-error] shot until timed out:', s.until.slice(0, 160));
        if (s.settle) await wait(s.settle);
      } else await wait(s.wait ?? 700);
      if (s.out) {
        const img = await w.webContents.capturePage();
        fss.writeFileSync(s.out, img.toPNG());
        console.log('shot', s.out);
      }
    }
    app.exit(0);
  });
}
