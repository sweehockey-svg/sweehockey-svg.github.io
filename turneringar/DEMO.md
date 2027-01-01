# Prova laganmälan utan Supabase

Öppna `/turneringar/demo.html` eller välj **Öppna demoläget** på den vanliga anmälningssidan.

1. Välj **Anmäl lag** i den öppna democupen.
2. Skapa ett testlag med ett valfritt numeriskt testvärde för EA Club ID. Välj laget och börja anmälan.
3. Sök på `DEMO` för fiktiva befintliga spelare. Välj spelaren och lägg till i truppen.
4. Öppna **Spelaren finns inte i databasen** för att skapa en egen testspelare i det lokala demoregistret.
5. När truppen har två spelare kan du prova **Skicka anmälan**. Fliken **Arrangör** låter dig även prova granskning. Alla EA-ID:n och beslut är simulerade; ingen verklig EA-kontroll görs.

Demot sparar i webbläsarens localStorage under en enda separat nyckel: `seh-own-tournament-demo-v1`. Omladdning och återbesök behåller testuppgifterna i samma webbläsare. Andra personer som använder samma webbläsarprofil kan se dem, så använd testuppgifter. Lagringen delas inte mellan mobil och dator och är ingen säkerhetskopia.

**Nollställ demot** ersätter endast detta demots lokala uppgifter med en ny tom democup med framtida datum. Andra inställningar, inloggningar och sparade uppgifter lämnas orörda. **Lämna demoläget** öppnar den riktiga anmälningssidan. Ingen överföring eller import av demo till verklig anmälan finns.

## Avskiljning från drift

- Egen HTML-sida som laddar `demo.js` och det gemensamma formuläret. Ingen Supabase SDK, konfiguration eller riktig kontosession laddas av demosidan.
- Content Security Policy med `connect-src 'none'` och `form-action 'none'`. Demot har ingen nätverkskod eller vidarekoppling till riktiga databasfunktioner.
- Det gemensamma formuläret väljer demoadaptern endast på `/turneringar/demo.html`. Saknas adaptern visas ett fel; det får aldrig falla tillbaka till Supabase.
- Vanliga `/turneringar/` ignorerar demoadaptern. Demoexport märks `seh-own-demo-v1` och filnamn börjar med `demo-`.
- Inga databasändringar, EA-/SportsGamer-anrop, resultatändringar, manuella beslut eller schemändringar ingår.

Kör avskiljningstesterna från repositoryroten med `node tests/own-tournament-demo.test.mjs`. De verifierar bland annat befintlig/ny spelare, lokal inskickning och granskning, omladdning, nollställning, fel vid lokal lagring och att ingen riktig anslutning skapas i demo.
