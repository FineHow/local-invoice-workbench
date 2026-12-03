"""Windows/macOS desktop launcher, sharing the same local API and UI."""
import argparse
import logging
import os
import socket
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path


def main():
    from backend.storage import DATA, RESOURCES
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser', action='store_true', help='Use default browser instead of native window')
    parser.add_argument('--server', action='store_true', help='Serve only, for development and diagnostics')
    parser.add_argument('--port', type=int, default=17863)
    args = parser.parse_args()
    if not (RESOURCES / 'frontend/dist/index.html').is_file():
        raise RuntimeError('前端未构建。请先运行 frontend 中的 npm run build。')
    logging.basicConfig(level=logging.INFO, format='%(asctime)s %(levelname)s %(message)s',
                        handlers=[logging.FileHandler(DATA / 'workbench.log', encoding='utf-8')])
    url = f'http://127.0.0.1:{args.port}'
    try:
        with socket.socket() as probe:
            probe.bind(('127.0.0.1', args.port))
    except OSError:
        import json
        with urllib.request.urlopen(url+'/api/health', timeout=3) as response:
            running = json.load(response)
            if running.get('app') != 'smart-invoice-workbench':
                raise RuntimeError(f'端口 {args.port} 被其他软件占用，请使用 --port 指定其他端口')
            if Path(running.get('dataDir', '')).resolve() != DATA:
                raise RuntimeError('当前端口已打开另一个目录下的票据工作台。请退出旧版后再打开，或用 --port 指定其他端口。')
        webbrowser.open(url)
        return
    import uvicorn
    from backend.app import app, CANCEL, POOL
    server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', port=args.port, log_config=None, access_log=False))
    if args.server or args.browser:
        if args.browser:
            threading.Timer(1.5, lambda: webbrowser.open(url)).start()
        server.run()
        return
    worker = threading.Thread(target=server.run, daemon=True)
    worker.start()
    for _ in range(100):
        if server.started:
            break
        time.sleep(.1)
    if not server.started:
        raise RuntimeError('本机服务启动失败，请查看 workbench.log')
    try:
        import webview
        webview.settings['ALLOW_DOWNLOADS'] = True
        window = webview.create_window('票据识别工作台', url, width=1440, height=940, min_size=(1050, 720), confirm_close=True)
        window.events.loaded += lambda: logging.info('Desktop window loaded')
        webview.start(gui='cocoa' if sys.platform == 'darwin' else 'edgechromium',
                      private_mode=False, storage_path=str(DATA / 'webview'))
    except Exception:
        logging.exception('Native WebView failed; opening default browser')
        webbrowser.open(url)
        worker.join()
    finally:
        for event in list(CANCEL.values()):
            event.set()
        # A current OCR request may finish; its result is persisted before shutdown.
        POOL.shutdown(wait=True, cancel_futures=False)
        server.should_exit = True
        worker.join(timeout=5)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        logging.exception('Launcher failed')
        if '--server' in sys.argv:
            sys.exit(1)
        if os.name == 'nt':
            import ctypes
            ctypes.windll.user32.MessageBoxW(None, str(exc), '票据工作台启动失败', 0x10)
        raise
