"""Run with python tests/hallenlicht_browser.py .pages-site (Playwright Chromium)."""
import os
import sys
import threading
from functools import partial
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote, urljoin, urlsplit, unquote
from playwright.sync_api import sync_playwright


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def inspect_site(root, browser, origin):
    errors = []
    context = browser.new_context(reduced_motion="reduce")
    page = context.new_page()
    page.set_default_timeout(5000)
    page.on("pageerror", lambda exc: errors.append((page.url, str(exc))))
    page.on("response", lambda r: errors.append((r.url, r.status)) if r.status >= 400 else None)
    page.on("console", lambda m: errors.append((page.url, m.text)) if m.type == "error" else None)
    pages = [root / "index.html", root / "404.html", *sorted((root / "pages").rglob("*.html"))]
    widths = (1440, 1280, 1024, 851, 768, 390, 320)
    checked = 0

    def resize(width):
        page.set_viewport_size({"width":width, "height":900})
        page.evaluate("() => new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(r))))")

    for path in pages:
        if 'id="header-container"' not in path.read_text(encoding="utf-8"):
            continue
        rel = path.relative_to(root).as_posix()
        page.goto(origin+"/"+quote(rel), wait_until="networkidle")
        page.wait_for_selector("#header-container .menu", state="attached")
        assert page.locator("main h1").count()==1, rel
        assert page.locator("link[rel=icon]").count(), rel
        for href in page.locator("a[href],img[src]").evaluate_all("els=>els.map(e=>e.href||e.src)"):
            url = urlsplit(urljoin(page.url,href))
            if url.hostname in ("127.0.0.1","www.ttf-laudenbach.de") and not (root/unquote(url.path).lstrip("/")).exists():
                errors.append((rel,"Link",href))
        for width in widths:
            resize(width)
            overflow = page.evaluate("""() => [...document.querySelectorAll('body,main,.box,h1:not(.visually-hidden),h2,.contact-form,.menu,.footer')]
                .filter(n=>n.clientWidth && n.scrollWidth > n.clientWidth+2)
                .map(n=>[n.className||n.tagName,n.scrollWidth-n.clientWidth])""")
            if overflow:
                errors.append((rel,width,overflow))
            if path.name=="index.html":
                for tab in ("past","upcoming"):
                    page.locator(f'[data-home-games-view="{tab}"]').click()
                    issue = page.evaluate("""() => {
                      const rect = s=>document.querySelector(s).getBoundingClientRect();
                      const gap = (a,b,edge)=>Math.abs(rect(a)[edge]-rect(b)[edge]);
                      if(innerWidth>850) {
                        if(gap('.home-right','.gamecard','bottom')>1) return 'Spielgeschehen';
                        if(gap('#kontakt','#teamcard','top')>1||gap('#kontakt','#teamcard','bottom')>1)return 'Kontakt';
                      } else if([...document.querySelectorAll('.home-row .box')].some(b=>Math.abs(b.offsetWidth-rect('.home-row').width)>1))return 'Kartenbreite';
                      if([...document.querySelectorAll('.table-scroll')].some(n=>n.clientWidth && n.scrollWidth>n.clientWidth+1))return 'Tabellenbreite';
                      if(rect('.home-games').bottom>rect('.gamecard').bottom)return 'Überlauf';
                    }""")
                    if issue: errors.append((rel,width,tab,issue))
                for _ in range(page.locator(".news-slide").count()):
                    page.locator(".news-slider__button--next").click()
                    resize(width)
                    if width>850:
                        assert page.evaluate("Math.abs(document.querySelector('.home-right').getBoundingClientRect().bottom-document.querySelector('.gamecard').getBoundingClientRect().bottom)<2"),width
            checked+=1
        print(rel, "OK" if not any(err[0]==rel for err in errors) else "PRÜFEN",flush=True)
        if path.name=="index.html":
            page.locator(".nav-toggle").click()
            page.locator(".dropdown-link").first.click()
            assert page.locator(".is-open .submenu").first.is_visible()
            page.locator(".is-open .submenu a").first.focus()
            page.keyboard.press("Escape")
            assert not page.locator(".is-open").count()
            page.keyboard.press("Escape")
            assert not page.locator("nav").is_visible()
            assert not page.locator("form").evaluate("form=>form.checkValidity()")
        if path.name=="spielplaene.html":
            assert page.locator("#schedule tbody tr").count()>0
            page.locator('[data-view="calendar"]').click()
            assert page.locator(".match-day").count()
            for width in widths:
                resize(width)
                assert page.evaluate("document.body.scrollWidth <= innerWidth"),width
            page.locator("#team").select_option("herren3")
            assert page.locator(".match-day article a").first.text_content()=="3. Herren"
            page.locator('[data-view="list"]').click()
            assert page.locator("#schedule tbody tr").count()
        if path.name=="ewigeRangliste.html":
            assert page.locator(".place").count()>=3
            page.locator("#registered").check()
            assert page.locator("#rangliste-body tr:visible:not(.ranking-player--registered)").count()==0
            page.locator("#registered").uncheck()
            first = page.locator(".ranking-player-name").first.text_content()
            page.fill("#searchInput",first)
            page.locator(".table-ewigeRangliste th button").nth(1).click()
            assert page.locator("#rangliste-body tr:visible").count()==1
            with page.expect_download():
                page.locator("#rangliste-export").click()
        if page.locator(".team-grid").count():
            assert page.locator(".own-team").count()==1,rel
            assert page.locator(".own-team td").count()==9
            assert page.locator(".table-schedule tbody tr").count()
            assert page.locator(".result").first.evaluate("n=>getComputedStyle(n).textAlign")=="center"
        if path.name=="training.html":
            assert not page.locator("iframe").count()
        if path.name=="historischeFotos.html":
            page.locator(".images-nav-toggle").click()
            assert page.locator("#images-navigation-panel").is_visible()
            page.keyboard.press("Escape")
    print(checked,"Ansichten",len(errors),"Fehler",flush=True)
    for error in errors: print(error)
    context.close()
    assert not errors


if __name__=="__main__":
    root = Path(sys.argv[1]).resolve()
    assert (root / "assets/data/sport.json").exists()
    with ThreadingHTTPServer(("127.0.0.1",0),partial(Handler,directory=str(root))) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE"))
        try:
            inspect_site(root,browser,"http://127.0.0.1:"+str(server.server_port))
        finally:
            browser.close()
            server.shutdown()
