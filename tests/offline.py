"""Offline startup and report library checks against a local HTTP server."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*args):pass

server=ThreadingHTTPServer(('127.0.0.1',0),Quiet)
Thread(target=server.serve_forever,daemon=True).start()
try:
 with sync_playwright() as engine:
  browser=engine.chromium.launch(channel='chrome')
  ctx=browser.new_context()
  page=ctx.new_page()
  errors=[]
  page.on('pageerror',lambda e: errors.append(str(e)))
  page.goto(f'http://127.0.0.1:{server.server_port}/')
  page.evaluate("navigator.serviceWorker.ready.then(()=>true)")
  page.wait_for_function("async()=>!!navigator.serviceWorker.controller && !!await caches.match('./vendor/xlsx.full.min.js')")
  ctx.set_offline(True)
  page.reload()
  assert page.locator('#login-email').is_visible()
  assert page.evaluate("typeof window.XLSX==='undefined'")
  assert page.evaluate("loadExports(new Set(['xlsx','pdf']),true)")
  assert not errors,errors
  print('PASS offline shell, login, exports')
  browser.close()
finally:
 server.shutdown()
