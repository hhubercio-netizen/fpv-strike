import { cloneSettings, defaultSettings, type Settings } from '../core/settings';
import type { Sticks } from '../input/Input';
import { bfRate } from '../drone/rates';
import { WARHEADS, WARHEAD_ORDER } from '../combat/warheads';

interface MenuHandlers {
  onStart(): void;
  onChange(s: Settings): void;
}

type Page = 'main' | 'settings' | 'controls';

const CHANNELS = [
  ['throttle', 'Gaz'],
  ['yaw', 'Yaw (obrót)'],
  ['pitch', 'Pitch (przód/tył)'],
  ['roll', 'Roll (przechył)'],
] as const;

export class Menu {
  readonly root: HTMLDivElement;
  visible = true;
  private page: Page = 'main';
  private started = false;
  private axisBars: HTMLDivElement[] = [];
  private chanBars: Record<string, HTMLDivElement> = {};
  private padLabel: HTMLDivElement | null = null;

  constructor(
    parent: HTMLElement,
    private settings: Settings,
    private h: MenuHandlers,
  ) {
    this.root = document.createElement('div');
    this.root.className = 'menu';
    parent.appendChild(this.root);
    this.render();
  }

  show(started: boolean): void {
    this.started = started;
    this.visible = true;
    this.page = 'main';
    this.root.style.display = '';
    this.render();
  }

  hide(): void {
    this.visible = false;
    this.root.style.display = 'none';
  }

  private go(p: Page): void {
    this.page = p;
    this.render();
  }

  private changed(): void {
    this.h.onChange(this.settings);
    const mr = this.root.querySelector<HTMLElement>('#maxrate');
    if (mr) mr.textContent = this.maxRateText();
  }

  private maxRateText(): string {
    const s = this.settings;
    const rp = Math.round(bfRate(1, s.rcRate, s.superRate, s.expo));
    const ry = Math.round(bfRate(1, s.yawRcRate, s.yawSuperRate, s.yawExpo));
    return `Maks. obrót: roll/pitch ${rp}°/s, yaw ${ry}°/s`;
  }

  private render(): void {
    this.axisBars = [];
    this.chanBars = {};
    this.padLabel = null;
    if (this.page === 'main') this.renderMain();
    else if (this.page === 'settings') this.renderSettings();
    else this.renderControls();
  }

  private renderMain(): void {
    const w = WARHEADS[this.settings.warhead];
    const wOpts = WARHEAD_ORDER.map(
      (id) =>
        `<option value="${id}" ${id === this.settings.warhead ? 'selected' : ''}>${WARHEADS[id].name} (+${WARHEADS[id].mass} kg)</option>`,
    ).join('');
    this.root.innerHTML = `
      <div class="panel main">
        <h1>FPV STRIKE</h1>
        <p class="sub">Etap 2 &mdash; cele, głowice i trafienia</p>
        <div class="warhead-pick">
          <label>Głowica:
            <select data-key="warhead">${wOpts}</select>
          </label>
          <p class="hint" id="wh-desc">${w.description}</p>
        </div>
        <button data-act="start" class="big">${this.started ? 'WRÓĆ DO LOTU' : 'LEĆ'}</button>
        <button data-act="settings">USTAWIENIA</button>
        <button data-act="controls">STEROWANIE</button>
        <div class="pad-status"></div>
      </div>`;
    this.padLabel = this.root.querySelector('.pad-status');
    const sel = this.root.querySelector<HTMLSelectElement>('[data-key="warhead"]');
    sel?.addEventListener('input', () => {
      this.settings.warhead = sel.value as Settings['warhead'];
      const desc = this.root.querySelector('#wh-desc');
      if (desc) desc.textContent = WARHEADS[this.settings.warhead].description;
      this.changed();
    });
    this.bindNav();
  }

  private renderControls(): void {
    this.root.innerHTML = `
      <div class="panel">
        <h2>Sterowanie</h2>
        <div class="cols">
          <div>
            <h3>Pad PS4 (Mode 2)</h3>
            <table>
              <tr><td>Lewa gałka góra/dół</td><td>Gaz (środek = ${this.settings.throttleMid}%)</td></tr>
              <tr><td>Lewa gałka lewo/prawo</td><td>Yaw</td></tr>
              <tr><td>Prawa gałka</td><td>Pitch / Roll</td></tr>
              <tr><td>✕ Krzyżyk</td><td>Uzbrój / rozbrój / start po rozbiciu</td></tr>
              <tr><td>○ Kółko</td><td>Powrót na start</td></tr>
              <tr><td>△ Trójkąt</td><td>Tryb ACRO / ANGLE</td></tr>
              <tr><td>□ Kwadrat</td><td>Kamera FPV / zza drona</td></tr>
              <tr><td>L1 / R1</td><td>Kąt kamery − / +</td></tr>
              <tr><td>D-pad →</td><td>Zmiana głowicy (przed uzbrojeniem)</td></tr>
              <tr><td>D-pad ↑</td><td>Znaczniki celów wł./wył.</td></tr>
              <tr><td>Options</td><td>Menu</td></tr>
            </table>
          </div>
          <div>
            <h3>Klawiatura</h3>
            <table>
              <tr><td>W / S</td><td>Gaz + / − (X = zero)</td></tr>
              <tr><td>A / D</td><td>Yaw</td></tr>
              <tr><td>Strzałki</td><td>Pitch / Roll</td></tr>
              <tr><td>Spacja</td><td>Uzbrój / rozbrój</td></tr>
              <tr><td>R</td><td>Powrót na start</td></tr>
              <tr><td>M</td><td>Tryb ACRO / ANGLE</td></tr>
              <tr><td>C</td><td>Kamera</td></tr>
              <tr><td>Q / E</td><td>Kąt kamery</td></tr>
              <tr><td>G / H</td><td>Zmiana głowicy / znaczniki celów</td></tr>
              <tr><td>Esc</td><td>Menu</td></tr>
            </table>
            <p class="hint">Na klawiaturze polecam tryb ANGLE.</p>
          </div>
        </div>
        <p class="hint">Uzbrajanie: gaz musi być na zero (lewa gałka w dół do oporu) i wciśnij ✕.
        Po puszczeniu gałki gaz wraca na ${this.settings.throttleMid}% (można zmienić w Ustawieniach). Pad musi wcisnąć dowolny przycisk, zanim przeglądarka go wykryje.</p>
        <button data-act="main">WSTECZ</button>
      </div>`;
    this.bindNav();
  }

  private slider(label: string, key: keyof Settings, min: number, max: number, step: number, unit = ''): string {
    const v = this.settings[key] as number;
    return `<label class="row"><span>${label}</span>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${v}" data-key="${key}">
      <output>${v}${unit}</output></label>`;
  }

  private renderSettings(): void {
    const s = this.settings;
    const axisOpts = (sel: number) =>
      Array.from({ length: 8 }, (_, i) => `<option value="${i}" ${i === sel ? 'selected' : ''}>oś ${i}</option>`).join('');
    const chanRows = CHANNELS.map(
      ([k, label]) => `
      <div class="row chan">
        <span>${label}</span>
        <select data-axis="${k}">${axisOpts(s.axes[k].axis)}</select>
        <label class="inv"><input type="checkbox" data-inv="${k}" ${s.axes[k].invert ? 'checked' : ''}> odwróć</label>
        <div class="bar"><div class="fill" data-chan="${k}"></div></div>
      </div>`,
    ).join('');

    this.root.innerHTML = `
      <div class="panel wide">
        <h2>Ustawienia</h2>
        <div class="cols">
          <div>
            <h3>Lot</h3>
            <label class="row"><span>Tryb</span>
              <select data-key="mode">
                <option value="acro" ${s.mode === 'acro' ? 'selected' : ''}>ACRO (pełna kontrola)</option>
                <option value="angle" ${s.mode === 'angle' ? 'selected' : ''}>ANGLE (samopoziomowanie)</option>
              </select></label>
            ${this.slider('RC Rate', 'rcRate', 0.5, 2.5, 0.05)}
            ${this.slider('Super Rate', 'superRate', 0, 0.95, 0.01)}
            ${this.slider('Expo', 'expo', 0, 1, 0.01)}
            ${this.slider('Yaw RC Rate', 'yawRcRate', 0.5, 2.5, 0.05)}
            ${this.slider('Yaw Super Rate', 'yawSuperRate', 0, 0.95, 0.01)}
            ${this.slider('Yaw Expo', 'yawExpo', 0, 1, 0.01)}
            <p class="hint" id="maxrate">${this.maxRateText()}</p>
            ${this.slider('Maks. kąt (ANGLE)', 'angleLimit', 20, 80, 1, '°')}
            <h3>Kamera i obraz</h3>
            ${this.slider('Kąt kamery', 'cameraTilt', 0, 60, 1, '°')}
            ${this.slider('FOV (pionowy)', 'fov', 60, 120, 1, '°')}
            <label class="row"><span>Cienie</span><input type="checkbox" data-key="shadows" ${s.shadows ? 'checked' : ''}></label>
            <label class="row"><span>Znaczniki celów</span><input type="checkbox" data-key="targetMarkers" ${s.targetMarkers ? 'checked' : ''}></label>
            ${this.slider('Głośność', 'volume', 0, 1, 0.05)}
          </div>
          <div>
            <h3>Pad / aparatura</h3>
            <div class="pad-status"></div>
            <label class="row"><span>Źródło gazu</span>
              <select data-key="throttleSource">
                <option value="stick" ${s.throttleSource === 'stick' ? 'selected' : ''}>Gałka</option>
                <option value="r2" ${s.throttleSource === 'r2' ? 'selected' : ''}>Spust R2</option>
              </select></label>
            ${this.slider('Gaz w środku (pad)', 'throttleMid', 10, 60, 1, '%')}
            ${this.slider('Martwa strefa', 'deadzone', 0, 0.2, 0.01)}
            <h3>Kanały</h3>
            ${chanRows}
            <h3>Surowe osie</h3>
            <div class="axes"></div>
            <p class="hint">Aparatura RC przez USB: poruszaj drążkami, sprawdź, która oś się rusza, i przypisz ją do kanału.</p>
          </div>
        </div>
        <button data-act="reset">PRZYWRÓĆ DOMYŚLNE</button>
        <button data-act="main">WSTECZ</button>
      </div>`;

    const axesDiv = this.root.querySelector('.axes')!;
    for (let i = 0; i < 8; i++) {
      const row = document.createElement('div');
      row.className = 'row axis';
      row.innerHTML = `<span>oś ${i}</span><div class="bar"><div class="fill"></div></div>`;
      axesDiv.appendChild(row);
      this.axisBars.push(row.querySelector('.fill') as HTMLDivElement);
    }
    this.root.querySelectorAll<HTMLDivElement>('[data-chan]').forEach((el) => (this.chanBars[el.dataset.chan!] = el));
    this.padLabel = this.root.querySelector('.pad-status');

    this.root.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]').forEach((el) => {
      el.addEventListener('input', () => {
        const key = el.dataset.key as keyof Settings;
        const rec = this.settings as unknown as Record<string, unknown>;
        if (el instanceof HTMLInputElement && el.type === 'checkbox') rec[key] = el.checked;
        else if (el instanceof HTMLInputElement && el.type === 'range') {
          rec[key] = parseFloat(el.value);
          const out = el.parentElement?.querySelector('output');
          if (out) {
            const unit =
              key === 'cameraTilt' || key === 'fov' || key === 'angleLimit'
                ? '°'
                : key === 'throttleMid'
                  ? '%'
                  : '';
            out.textContent = el.value + unit;
          }
        } else rec[key] = el.value;
        this.changed();
      });
    });
    this.root.querySelectorAll<HTMLSelectElement>('[data-axis]').forEach((el) => {
      el.addEventListener('input', () => {
        this.settings.axes[el.dataset.axis as keyof Settings['axes']].axis = parseInt(el.value, 10);
        this.changed();
      });
    });
    this.root.querySelectorAll<HTMLInputElement>('[data-inv]').forEach((el) => {
      el.addEventListener('input', () => {
        this.settings.axes[el.dataset.inv as keyof Settings['axes']].invert = el.checked;
        this.changed();
      });
    });
    this.bindNav();
  }

  private bindNav(): void {
    this.root.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.addEventListener('click', () => {
        const act = b.dataset.act;
        if (act === 'start') this.h.onStart();
        else if (act === 'reset') {
          Object.assign(this.settings, cloneSettings(defaultSettings));
          this.changed();
          this.render();
        } else this.go(act as Page);
      });
    });
  }

  /** Podgląd na żywo osi pada i kanałów. */
  updateLive(gp: Gamepad | null, sticks: Sticks): void {
    if (!this.visible) return;
    if (this.padLabel) {
      this.padLabel.textContent = gp
        ? `Wykryto: ${gp.id.slice(0, 60)}`
        : 'Brak pada - podłącz i wciśnij dowolny przycisk';
      this.padLabel.classList.toggle('ok', !!gp);
    }
    if (gp) {
      this.axisBars.forEach((bar, i) => {
        const v = gp.axes[i];
        if (v === undefined) {
          bar.style.width = '0';
          return;
        }
        bar.style.left = `${50 + Math.min(0, v) * 50}%`;
        bar.style.width = `${Math.abs(v) * 50}%`;
      });
    }
    const set = (k: string, v: number, centered: boolean) => {
      const bar = this.chanBars[k];
      if (!bar) return;
      if (centered) {
        bar.style.left = `${50 + Math.min(0, v) * 50}%`;
        bar.style.width = `${Math.abs(v) * 50}%`;
      } else {
        bar.style.left = '0';
        bar.style.width = `${v * 100}%`;
      }
    };
    set('throttle', sticks.throttle, false);
    set('yaw', sticks.yaw, true);
    set('pitch', sticks.pitch, true);
    set('roll', sticks.roll, true);
  }
}
