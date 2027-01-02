"""Skapar grafikbilderna från sidorna i repot och postar dem till Discord."""
import datetime, functools, http.server, json, os, pathlib, threading
import requests
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = ROOT / "discord-grafik"
ALL_PAGES = ["statistiktoppen", "veckans-lag", "veckans-prestationer", "veckans-spelare"]
TITLES = {"statistiktoppen": "Statistiktoppen", "veckans-lag": "Veckans lag",
          "veckans-prestationer": "Veckans prestationer", "veckans-spelare": "Veckans spelare"}
# Schemat: timmen (UTC) i cron-raden ger divisionen, veckodagen ger sidan.
SLOTS = {"7": "elite", "9": "pro", "11": "lite", "13": "core", "15": "neo"}
DAYS = {0: "veckans-lag", 1: "veckans-spelare", 2: "statistiktoppen", 5: "veckans-prestationer"}  # måndag, tisdag, onsdag, lördag
SCHEDULE = os.environ.get("SCHEDULE", "")
if SCHEDULE:
    DIVISIONS = [SLOTS[SCHEDULE.split()[1]]]
    PAGES = [DAYS[datetime.datetime.now(datetime.timezone.utc).weekday()]]
else:
    DIVISIONS = [d.strip() for d in (os.environ.get("DIVISIONS") or "elite").split(",") if d.strip()]
    PAGES = [os.environ["PAGE"]] if os.environ.get("PAGE") in ALL_PAGES else ALL_PAGES
WEBHOOK = os.environ.get("DISCORD_WEBHOOK", "")
POST = os.environ.get("POST") == "true"


def last_full_week():
    """Måndag–söndag veckan innan."""
    today = datetime.datetime.now(datetime.timezone.utc).date()
    monday = today - datetime.timedelta(days=today.weekday())
    return monday - datetime.timedelta(days=7), monday - datetime.timedelta(days=1)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    if POST and not WEBHOOK:
        raise SystemExit("Hemligheten DISCORD_WEBHOOK saknas.")
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    OUT.mkdir(exist_ok=True)
    made = {}
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 1700, "height": 2000})
        for division in DIVISIONS:
            for name in PAGES:
                query = f"division={division}"
                if name in ("veckans-lag", "veckans-spelare"):
                    start, end = last_full_week()
                    query += f"&period=custom&from={start}&to={end}"
                page.goto(f"{base}/{name}.html?{query}")
                page.wait_for_function(
                    "!document.getElementById('status').textContent.startsWith('Hämtar')", timeout=120000)
                status = page.inner_text("#status")
                if status.startswith("Kunde inte"):
                    raise SystemExit(f"{name} {division}: {status}")
                if status.startswith("0 matcher"):
                    print(f"Hoppar över {name} {division}: inga matcher")
                    continue
                empty = page.evaluate("""() => {
                    const player = document.getElementById('player'), canvas = document.getElementById('c');
                    return (player && !player.options.length) || Number(document.body.dataset.missing) > 0
                        || (location.pathname.includes('prestationer') && canvas.height === 620);
                }""")
                if empty:
                    print(f"Hoppar över {name} {division}: för få uppgifter för en hel bild")
                    continue
                # Full storlek. Skärmbild fungerar även om en logga inte går att exportera.
                page.add_style_tag(content="body{padding:0}canvas{max-width:none;width:1600px}")
                path = OUT / f"{name}_{division}.png"
                page.locator("#c").screenshot(path=str(path))
                made.setdefault(division, []).append(path)
                print("Skapade", path.name)
        browser.close()
    server.shutdown()

    if not POST:
        print("Testkörning: inget postades till Discord.")
        return
    for division, paths in made.items():
        files = {f"files[{i}]": (x.name, x.read_bytes(), "image/png") for i, x in enumerate(paths)}
        names = ", ".join(TITLES[x.stem.rsplit("_", 1)[0]] for x in paths)
        payload = {"content": f"**{names} – ECL ’27 Winter {division.capitalize()}**", "allowed_mentions": {"parse": []}}
        response = requests.post(WEBHOOK, data={"payload_json": json.dumps(payload)}, files=files, timeout=60)
        if not response.ok:
            # Skriv aldrig ut adressen: den är hemlig.
            raise SystemExit(f"Discord svarade {response.status_code}")
        print("Postade", division)


if __name__ == "__main__":
    main()
