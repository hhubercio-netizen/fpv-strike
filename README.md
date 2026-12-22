# FPV Strike

Wojenny symulator dronów FPV w przeglądarce (Three.js + TypeScript + Vite).

## Uruchomienie

```powershell
npm.cmd install
npm.cmd run dev      # http://localhost:5173
npm.cmd test         # testy fizyki i rates
npm.cmd run build    # wersja produkcyjna w dist/
```

## Etap 1 (gotowy): trening lotu

- Fizyka quada 5" (ciąg, opór w osiach drona, bateria 6S z przysiadem napięcia).
- Tryby ACRO (rates Betaflight: RC Rate / Super Rate / Expo) i ANGLE.
- Pad PS4 (Mode 2), klawiatura, mapowanie osi pod aparaturę RC.
- Kamera FPV z regulowanym kątem + kamera zza drona.
- Analogowy obraz FPV, zakłócenia rosnące z odległością i za wzgórzami.
- OSD w stylu Betaflight, proceduralny dźwięk silników.
- Mapa 2x2 km: pola, pasy drzew, wioska, ferma, drogi, linia energetyczna.

## Etap 2 (gotowy): cele, głowice i trafienia

- 5 proceduralnych typów pojazdów: motocykl, pickup, ciężarówka z amunicją, BWP, czołg z klatką przeciwdronową.
- Strefy trafień (przód pancerza, boki, klatka nad wieżą, styk wieży, tył silnika, ładunek amunicji).
- 4 głowice: HEAT, FRAG, THERMO, TANDEM (wpływają na masę/TWR drona i przebicie klatki/pancerza).
- Stany pojazdów: sprawny → uszkodzony → unieruchomiony → zniszczony (dym, płonący wrak, wtórna eksplozja amunicji).
- Powtórka uderzenia (zerwanie obrazu FPV → kamera obserwacyjna + raport trafienia) i automatyczny respawn drona.
- Znaczniki celów 2D (`H` / D-pad ↑) oraz zmiana głowicy (`G` / D-pad →).

## Etap 3 (gotowy): misje, AI, WRE, przechwytywanie, kamera FPV i wiatr

- Silnik misji z pliku JSON (`src/missions/missions.json`):
  1. **Zasadzka na konwój** – kolumna jadąca drogą; zniszczenie pierwszego pojazdu blokuje resztę, lekkie auta uciekają zygzakiem.
  2. **Strefa WRE** – stacja zakłócająca (jammer) wprowadzająca pasy RF i drgania sterowania w promieniu 250 m + osłona BWP/czołgu z ostrzałem KM.
  3. **Przechwycenie** – wrogie drony rozpoznawcze (Mavic) i drony-amunicja (Shahed) lecące na bazę; zestrzelenie w powietrzu (zbliżeniowo, większy promień z FRAG).
  4. **Wolne polowanie** – swobodny lot bez limitu dronów.
- Podsumowanie misji (ocena 1–3 gwiazdki zapisywana w `localStorage`).
- **Kamera FPV** z lekko "chunky" analogową rozdzielczością (~520×310), mocniejszą dystorsją szerokokątną, liniami przeplotu i zakłóceniami WRE.
- **Wiatr** z podmuchami: wpływa na lot drona (opór względem powietrza i dryf), znosi dym z wraków i jest pokazany na OSD.

## Etap 4 (gotowy): 6 map, kampania 15 misji, termowizja, światłowód, bombowiec i szkoła latania

- **6 pełnych map** (`src/maps/maps.ts`):
  1. Step i wioska
  2. Las i okopy (gęste bory, ziemianki, wąskie przesmyki)
  3. Zrujnowane miasto (wielopiętrowe bloki do chowania się przed ostrzałem KM)
  4. Port i przemysł (wielkie hale, stosy kontenerów, silosy)
  5. Zima nad rzeką (śnieg, zamarznięta rzeka, gęsta mgła i silny wiatr)
  6. Noc z **kamerą termowizyjną** (White-Hot, gorące pojazdy i drony świecą białym ciepłem; przełącznik `T` / `L3`)
- **6 ram dronów gracza** (`src/drone/frames.ts`): 5" Kamikaze, 7" Uderzeniowy, 10" Ciężki, Przechwytujący, **7" Światłowód** (odporny na WRE, limit 950 m kabla), **Bombowiec Hexa** (zrzut 4 granatów przez `B` / `L2` + kamera w dół `V` / `R3`).
- **5 typów wrogich dronów**: Mavic, Shahed, Wrogi FPV, Ciężki bombowiec ("Baba Jaga"), Skrzydło zwiadowcze (Orlan).
- **Osłona (LOS)**: chowanie się za budynkami, drzewami i wzgórzami przerywa ostrzał z KM.
- **Kampania 15 misji** w tym **0. Szkoła latania** z bramkami FPV oraz **Wolne polowanie** z wyborem dowolnej z 6 map.

## Etap 5 (gotowy): 10 map, kampania 20 misji, Warsztat, kredyty i szlif

- **10 pełnych map** (`src/maps/maps.ts`):
  1. Step i wioska
  2. Las i okopy
  3. Zrujnowane miasto
  4. Port i przemysł
  5. Zima nad rzeką
  6. Noc (Termowizja White-Hot + zielona Noktowizja NVG pod `T` / `L3`)
  7. Pustynia i kanion (wydmy, czerwone skały, gliniana osada)
  8. Górska przełęcz (wysokie strome szczyty, kręta dolina)
  9. Baza lotnicza (pas startowy, hangary łukowe, wieża kontroli, zbiorniki paliwa)
  10. Bagna o świcie (wschód słońca, niska mgła, rozlewiska wodne)
- **Warsztat FPV i waluta (`CR`)** (`src/save/workshop.ts`):
  - Kredyty za każdy zniszczony cel (+100 do +300 CR) oraz za ukończenie misji (+350 + premia za gwiazdki).
  - 5 linii ulepszeń (poziomy 0–3): **Silniki** (większy TWR), **Bateria Li-Ion** (+mAh, mniejszy przysiad), **VTX + Antena** (do 3 km zasięgu i odporność na WRE), **Szpula światłowodu** (do 1850 m kabla), **Wzmocniona rama i zasobnik** (do 4 trafień KM, 6 granatów dla Bombowca, +15% obrażeń).
- **20 misji** (`src/missions/missions.json`): Szkoła latania + 18 misji kampanii na wszystkich 10 mapach + Wolne polowanie z wyborem dowolnej z 10 map.
- **Ustawienia grafiki i optymalizacja**: wybór jakości grafiki (`Niska / Średnia / Wysoka`), stylu obrazu FPV (`Analogowy chunky / Cyfrowy ostry`) oraz podział bundla (`vite.config.ts`).

## Struktura

```
src/core      Game (pętla, dynamiczne mapy, kamera, powtórka), ustawienia
src/input     klawiatura / pad / aparatura
src/drone     fizyka (z wiatrem), 6 ram dronów, rates, model 3D, testy
src/combat    głowice, BombSystem (zrzut granatów), strefy trafień, obrażenia, testy
src/entities  pojazdy (AI, jammer, termo), 5 wrogich dronów, TargetManager
src/maps      definicje 10 map
src/missions  silnik misji, 20 misji JSON, FlightGates (szkoła latania), testy
src/save      Warsztat, kredyty, ulepszenia (localStorage)
src/world     teren, rzeka, bagna, niebo z chmurami, drogi, budynki, drzewa, LOS, wiatr
src/fx        shader FPV (chunky/cyfrowy + WRE + termo + NVG), wybuchy, dym, smugi KM
src/ui        OSD, znaczniki celów/bramek, menu kampanii, Warsztat i wyniki
src/audio     dźwięk silników i wybuchów
```
