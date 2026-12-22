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

## Struktura

```
src/core      Game (pętla, kamera, render), ustawienia
src/input     klawiatura / pad / aparatura
src/drone     fizyka, rates, model 3D, testy
src/world     teren, drogi, budynki, drzewa, kolizje
src/fx        shader obrazu FPV
src/ui        OSD, menu
src/audio     dźwięk silników
```
