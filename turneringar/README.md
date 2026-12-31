# Egna turneringar – förberedd registreringsdel

Anmälningssida: `/turneringar/`. Samma Discord-inloggning och administratörsroll som huvudsidan. Arrangören kan logga in via befintliga `/#/admin` och återvända hit.

## Klart i denna del

- Skapa egna turneringsutkast, ange säsong, datum, anmälningsstopp, trupplås och truppstorlek. Öppna eller stäng anmälan uttryckligen.
- Lagansvarig skapar lag med EA Club ID och anmäler det till en öppen turnering.
- Välj befintliga spelare ur `public.ehockey_players`. Sök även sparade alias och bekräftade EA-ID:n utan externa anrop.
- Nya spelare skapas atomiskt i samma centrala register med ett internt `SEH:`-ID och status `unresolved`. Ingen SportsGamer-identitet behövs. Ingen påhittad statistik eller historik skapas. Ett namn som redan finns återanvänds inte automatiskt: rätt person väljs uttryckligen.
- Truppregistreringar refererar centrala spelar-ID:n och har halvöppna giltighetsintervall `[från, till)`. Överlappande trupper i samma turnering spärras. Truppstorleken kontrolleras även mot framtida registreringar.
- EA Player ID och konsolplattform registreras som ett granskningsförslag. Administratören bekräftar med motivering. Detta är ett administrativt beslut, inte en påstådd automatisk EA-verifiering. Ett EA-ID får inte vara bekräftat för två olika spelare på samma plattform.
- Anmälan skickas in och granskas. Godkännande kräver rätt truppstorlek och bekräftade EA-kopplingar. Datumstyrda lagbyten, avslut och ändringslogg bevarar historiken.
- Export av den egna förberedelsen. Privat data är begränsad till lagansvarigs egna poster; arrangören kan granska alla egna turneringar.

## Avgränsning mot ECL och fortsatt aktivering

All egen administration ligger i `seh_native`. Det enda befintliga registret som kan få nya rader är `ehockey_players`, när en inloggad lagansvarig uttryckligen skapar en ny spelare. Befintliga spelarposter skrivs inte om. Tidigare matchresultat, manuella beslut, rådata, ECL-trupper, SportsGamer-arbetsflöden och synkscheman ändras inte.

`source_mode` är alltid `own-ea`. `sync_enabled` är låst till `false`. Egna turneringar läggs inte i ECLCHECKER:s nuvarande turneringskatalog eller publicerade resultatfiler. Ingen hämtning startas av anmälan eller av att någon öppnar sidan.

Matchinsamling och egna resultatvyer är nästa separata aktiveringssteg. Den kopplingen måste använda interna spelar-ID:n, EA Club ID, bekräftade EA Player ID + plattform samt truppen vid matchtidpunkten. Godkända resultat måste fortsatt bevara sina beslut och underlag; ett senare lagbyte får inte skriva om dem. Okänt EA-datum eller okänd spelaridentitet får inte automatiskt klassas som godkänd behörighet. SportsGamer får inte bli ett beroende för den egna varianten.

Supabase-trafikgränsen kan blockera inloggning och webbanmälningar tills tjänsten åter är tillgänglig. Sidan visar då ett tydligt fel och sparar inga uppgifter som den inte fått kvittens på. Ingen betaltjänst eller ny automatisk körning aktiveras.

## Lagring och skydd

Tre nya databasändringar under `supabase/migrations/` skapar endast den egna förberedelsen. RLS är aktiverat och direkt tabellåtkomst nekas. Smala publika RPC-omslag använder privata, kontrollerade funktioner. Discord-konto krävs för lagansvarig; administratörskontrollen återanvänder `seh_current_writer()`. `user_metadata` används inte för behörighet.

Anmälningar, ändringar och EA-kopplingar har ett granskningsspår. Kommandon har idempotenta begärans-ID:n och lås för samtidiga ändringar. Gamla revisioner nekas. Ogranskade klubbanspråk kan inte permanent ta över ett EA-lag globalt; bara en inskickad/godkänd anmälan per EA-klubb och turnering tillåts.

## Test

`tests/own-tournament-registration.sql` körs i en transaktion som avslutas med `ROLLBACK`. Testerna använder befintliga behörigheter utan att skapa eller ändra inloggningskonton. De verifierar anonymspärr, ägarskap, idempotens, centrala nya spelare, namn-/EA-identitet, godkännande, samtidighetsversioner, truppöverlapp, framtida truppgräns och lagbytesgränser. Testdata sparas inte.

Lokal webbläsarkontroll använder en separat testserver med testuppgifter. Den testservern och det simulerade inloggningsbiblioteket ingår inte i publiceringen.
