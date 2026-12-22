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

## Struktura

```
src/core      Game (pętla, kamera, render, powtórka), ustawienia
src/input     klawiatura / pad / aparatura
src/drone     fizyka (z wiatrem), rates, model 3D, testy
src/combat    głowice, strefy trafień, obrażenia, testy
src/entities  pojazdy (AI, jammer), wrogie drony, TargetManager
src/missions  silnik misji, missions.json, zapis gwiazdek, testy
src/world     teren, drogi, budynki, drzewa, kolizje, wiatr
src/fx        shader obrazu FPV (chunky + WRE), wybuchy, dym, smugi KM
src/ui        OSD, znaczniki celów, menu misji i wyników
src/audio     dźwięk silników i wybuchów
```
