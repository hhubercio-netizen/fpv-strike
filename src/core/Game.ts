import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadSettings, saveSettings, type Settings } from './settings';
import { Input, type Sticks } from '../input/Input';
import { Drone } from '../drone/Drone';
import { DRONE_FRAMES, FRAME_ORDER } from '../drone/frames';
import { DroneModel } from '../drone/DroneModel';
import { World, HALF } from '../world/World';
import { Sky } from '../world/Sky';
import { Wind } from '../world/Wind';
import { FpvShader } from '../fx/FpvShader';
import { Effects } from '../fx/Effects';
import { Tracers } from '../fx/Tracers';
import { Osd } from '../ui/Osd';
import { Menu } from '../ui/Menu';
import { MotorAudio } from '../audio/MotorAudio';
import { TargetManager, type DetonationReport } from '../entities/TargetManager';
import { WARHEADS, WARHEAD_ORDER, buildDroneSpec } from '../combat/warheads';
import { MISSIONS, evaluateMission, saveMissionResult } from '../missions/MissionManager';
import type { MissionDef } from '../missions/types';
import type { Vehicle } from '../entities/Vehicle';

const PHYSICS_DT = 1 / 240;
const SUN_DIR = new THREE.Vector3(0.45, 0.8, 0.35).normalize();
const _tmp = new THREE.Vector3();

interface ImpactReplay {
  timer: number;
  duration: number;
  focus: THREE.Vector3;
  angle: number;
  title: string;
  sub: string;
}

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private fpvPass: ShaderPass;
  private sun: THREE.DirectionalLight;

  private settings: Settings = loadSettings();
  private world: World;
  private sky: Sky;
  private wind = new Wind();
  private targets: TargetManager;
  private effects = new Effects();
  private tracers = new Tracers();
  private drone: Drone;
  private model = new DroneModel();
  private input: Input;
  private osd: Osd;
  private menu: Menu;
  private audio = new MotorAudio();

  private mission: MissionDef = MISSIONS[0];
  private missionElapsed = 0;
  private dronesUsed = 0;
  private missionEnded = false;

  private view: 'fpv' | 'chase' = 'fpv';
  private paused = true;
  private started = false;
  private acc = 0;
  private last = performance.now();
  private time = 0;
  private signal = 1;
  private jam = 0;
  private inCover = false;
  private spotted = false;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTime = 0;
  private chasePos = new THREE.Vector3();
  private tiltQ = new THREE.Quaternion();
  private replay: ImpactReplay | null = null;
  private jammedSticks: Sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const skyCol = new THREE.Color(0xc5d6e4);
    this.scene.background = skyCol;
    this.scene.fog = new THREE.Fog(skyCol, 180, 1450);
    this.scene.add(new THREE.HemisphereLight(0xd6e8ff, 0x5c6842, 1.15));
    this.sun = new THREE.DirectionalLight(0xfff1d6, 2.35);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -85;
    sc.right = sc.top = 85;
    sc.near = 1;
    sc.far = 420;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 3200);

    this.sky = new Sky(SUN_DIR);
    this.scene.add(this.sky.group);

    this.world = new World();
    this.scene.add(this.world.group);

    this.targets = new TargetManager(this.world);
    this.scene.add(this.targets.group);
    this.scene.add(this.effects.group);
    this.scene.add(this.tracers.group);
    this.scene.add(this.model.group);

    this.drone = new Drone(this.currentSpec(), this.world);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.fpvPass = new ShaderPass(FpvShader);
    this.composer.addPass(this.fpvPass);
    this.composer.addPass(new OutputPass());

    this.input = new Input(this.settings);
    this.osd = new Osd(container);
    this.menu = new Menu(container, this.settings, {
      onStart: (m) => this.startMission(m),
      onResume: () => this.resume(),
      onChange: (s) => this.applySettings(s),
    });

    // Załaduj pierwszą misję w tle dla menu
    this.setupMission(MISSIONS[0]);

    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.loop);
  }

  private setupMission(m: MissionDef): void {
    this.mission = m;
    this.missionElapsed = 0;
    this.dronesUsed = 0;
    this.missionEnded = false;
    this.wind.configure(m.windSpeed, m.windDirDeg);
    this.targets.loadMission(m);
    this.osd.clearMarkers();
    this.respawn();
  }

  private startMission(m: MissionDef): void {
    this.setupMission(m);
    this.resume();
    this.osd.flash(m.title.toUpperCase(), 2.2);
  }

  private currentSpec() {
    const f = DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
    const w = WARHEADS[this.settings.warhead] ?? WARHEADS.heat;
    return buildDroneSpec(f, w);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.input.setSettings(s);
    this.drone.spec = this.currentSpec();
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    if (this.renderer.shadowMap.enabled !== s.shadows) {
      this.renderer.shadowMap.enabled = s.shadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
  }

  private resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const pr = this.renderer.getPixelRatio();
    (this.fpvPass.uniforms.resolution.value as THREE.Vector2).set(w * pr, h * pr);
  }

  private resume(): void {
    this.audio.init();
    this.started = true;
    this.paused = false;
    this.menu.hide();
  }

  private pause(): void {
    this.paused = true;
    this.audio.mute();
    this.menu.show(this.started);
  }

  private respawn(): void {
    const w = this.world;
    const p = w.home.clone();
    p.y = w.heightAt(p.x, p.z) + this.drone.spec.radius * 0.5 + 0.02;
    this.drone.spec = this.currentSpec();
    this.drone.reset(p, w.homeYaw);
    this.input?.resetKeyboardThrottle();
    this.acc = 0;
    this.replay = null;
    this.chasePos.copy(p).add(new THREE.Vector3(0, 1, 2));
  }

  private handleDetonation(report: DetonationReport): void {
    const wh = WARHEADS[this.settings.warhead];
    const d = this.drone;
    d.state = 'crashed';
    d.vel.set(0, 0, 0);
    d.angVel.set(0, 0, 0);
    d.motorOutput = 0;
    this.dronesUsed++;

    let blastScale = wh.blastScale;
    let focusPos: THREE.Vector3 | null = null;
    let title = 'DETONACJA GŁOWICY';
    let sub = 'Brak trafienia w cel';

    if (report.interceptedDrone) {
      blastScale = 1.25;
      focusPos = report.point.clone();
      title = `PRZECHWYCONO: ${report.interceptedDrone.name}!`;
      sub = `Zestrzelenie w powietrzu (${wh.shortName}) • ✕ / SPACJA = nowy dron`;
    } else if (report.directTarget && report.directResult) {
      const v: Vehicle = report.directTarget;
      const r = report.directResult;
      const hpPct = Math.round((r.hpAfter / r.maxHp) * 100);
      focusPos = v.getWorldCenter(new THREE.Vector3());
      if (r.nextState === 'destroyed') {
        blastScale = Math.max(blastScale, v.def.deathBlastScale);
        title = `ZNISZCZONO: ${v.def.name}!`;
        sub = `Trafienie: ${r.zoneLabel} (-${r.damage} HP) • ✕ / SPACJA = nowy dron`;
      } else {
        const statusPl = r.nextState === 'immobilized' ? 'UNIERUCHOMIONY' : 'USZKODZONY';
        title = `${v.def.name}: ${statusPl} (${hpPct}% HP)`;
        const cageTxt = r.cageBlocked ? ' • KLATKA OSŁABIŁA UDERZENIE!' : '';
        sub = `Strefa: ${r.zoneLabel} (-${r.damage} HP)${cageTxt}`;
      }
    } else if (report.splashHits.length > 0) {
      const best = report.splashHits[0];
      focusPos = best.vehicle.getWorldCenter(new THREE.Vector3());
      const r = best.result;
      const hpPct = Math.round((r.hpAfter / r.maxHp) * 100);
      if (r.nextState === 'destroyed') {
        blastScale = Math.max(blastScale, best.vehicle.def.deathBlastScale);
        title = `ZNISZCZONO ODŁAMKAMI: ${best.vehicle.def.name}!`;
        sub = `Głowica ${wh.shortName} (-${r.damage} HP)`;
      } else {
        title = `TRAFIENIE ODŁAMKAMI: ${best.vehicle.def.name} (${hpPct}% HP)`;
        sub = `Głowica ${wh.shortName} (-${r.damage} HP)`;
      }
    }

    this.effects.explode(report.point, blastScale);
    this.audio.explode(blastScale);

    if (focusPos) {
      this.replay = {
        timer: 0,
        duration: 3.4,
        focus: focusPos,
        angle: Math.random() * Math.PI * 2,
        title,
        sub,
      };
    } else {
      this.osd.flash(`DETONACJA (${wh.shortName}) - ✕ / SPACJA = nowy dron`, 4);
    }
  }

  private checkMissionEnd(): void {
    if (this.missionEnded || this.replay) return;
    const outcome = evaluateMission({
      mission: this.mission,
      objectivesDone: this.targets.objectivesDone,
      objectivesTotal: this.targets.objectivesTotal,
      dronesUsed: this.dronesUsed,
      elapsedSec: this.missionElapsed,
      escapedCount: this.targets.escapedCount,
      baseHitCount: this.targets.baseHitCount,
    });
    if (outcome.status !== 'playing') {
      this.missionEnded = true;
      this.paused = true;
      this.audio.mute();
      saveMissionResult(this.mission.id, outcome);
      this.menu.showResult(this.mission, outcome);
    }
  }

  private updateVehicles(dt: number): void {
    for (const v of this.targets.vehicles) {
      if (v.secondaryTimer > 0) {
        v.secondaryTimer -= dt;
        if (v.secondaryTimer <= 0) {
          v.secondaryTimer = 0;
          v.getWorldCenter(_tmp);
          this.effects.explode(_tmp, 2.3);
          this.audio.explode(2.1);
          this.osd.flash(`WTÓRNA EKSPLOZJA AMUNICJI (${v.def.name})!`, 2.5);
        }
      }
      if (v.state !== 'intact') {
        v.smokeTimer -= dt;
        if (v.smokeTimer <= 0) {
          v.getSmokeWorldPos(_tmp);
          const burning = v.state === 'destroyed';
          this.effects.emitSmoke(_tmp, burning, this.wind.current);
          v.smokeTimer = burning ? 0.16 : v.state === 'immobilized' ? 0.22 : 0.38;
        }
      }
    }
  }

  private loop = (t: number): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (t - this.last) / 1000);
    this.last = t;
    this.time += dt;
    this.fpsFrames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime);
      this.fpsFrames = 0;
      this.fpsTime = 0;
    }

    const actions = this.input.update(dt);
    const sticks = this.input.sticks;
    const d = this.drone;

    if (actions.menu) {
      if (this.paused) {
        if (this.started && !this.missionEnded) this.resume();
      } else this.pause();
    }
    this.menu.updateLive(this.input.getGamepad(), sticks);

    if (!this.paused) {
      this.missionElapsed += dt;
      this.wind.update(dt);
      this.effects.update(dt);
      this.tracers.update(dt);
      this.updateVehicles(dt);

      const aiRes = this.targets.updateAI(dt, d.pos, d.vel.length(), d.state === 'armed', this.tracers);
      this.inCover = aiRes.inCover;
      this.spotted = aiRes.spotted;
      if (aiRes.droneShotDown && d.state === 'armed' && !this.replay) {
        d.state = 'crashed';
        d.vel.set(0, 0, 0);
        d.motorOutput = 0;
        this.dronesUsed++;
        this.effects.explode(d.pos, 0.7);
        this.audio.crash();
        this.osd.flash('STRĄCONY PRZEZ OSTRZAŁ KM! - ✕ / SPACJA = nowy dron', 4);
      }

      if (actions.frame) {
        if (d.state === 'armed') {
          this.osd.flash('ROZBRÓJ DRONA ABY ZMIENIĆ RAMĘ', 1.5);
        } else {
          const idx = (FRAME_ORDER.indexOf(this.settings.frame) + 1) % FRAME_ORDER.length;
          this.settings.frame = FRAME_ORDER[idx];
          this.applySettings(this.settings);
          const f = DRONE_FRAMES[this.settings.frame];
          this.osd.flash(`DRON: ${f.name} (${f.spec.capacityMah} mAh)`, 1.8);
        }
      }

      if (actions.markers) {
        this.settings.targetMarkers = !this.settings.targetMarkers;
        this.applySettings(this.settings);
        this.osd.flash(this.settings.targetMarkers ? 'ZNACZNIKI CELÓW: WŁ.' : 'ZNACZNIKI CELÓW: WYŁ.', 1.2);
      }

      if (actions.warhead) {
        if (d.state === 'armed') {
          this.osd.flash('ROZBRÓJ DRONA ABY ZMIENIĆ GŁOWICĘ', 1.5);
        } else {
          const idx = (WARHEAD_ORDER.indexOf(this.settings.warhead) + 1) % WARHEAD_ORDER.length;
          this.settings.warhead = WARHEAD_ORDER[idx];
          this.applySettings(this.settings);
          const wh = WARHEADS[this.settings.warhead];
          this.osd.flash(`GŁOWICA: ${wh.name} (+${wh.mass} kg)`, 1.8);
        }
      }

      if (this.replay) {
        this.replay.timer += dt;
        this.replay.angle += dt * 0.35;
        if (actions.arm || actions.respawn || this.replay.timer >= this.replay.duration) {
          this.respawn();
          this.checkMissionEnd();
        }
        this.audio.update(0, 0, 0, false, this.settings.volume);
      } else {
        if (actions.respawn) {
          this.respawn();
          this.osd.flash('POWRÓT NA START', 1.2);
        }
        if (actions.arm) {
          if (d.state === 'crashed') this.respawn();
          else if (d.state === 'armed') d.disarm();
          else {
            const why = d.tryArm();
            if (why === 'throttle') this.osd.flash('GAZ NA ZERO ABY UZBROIĆ', 2);
            else this.osd.flash(`ARMED (${WARHEADS[this.settings.warhead].shortName})`, 1.0);
          }
        }
        if (actions.mode) {
          this.settings.mode = this.settings.mode === 'acro' ? 'angle' : 'acro';
          this.applySettings(this.settings);
          this.osd.flash(this.settings.mode.toUpperCase(), 1);
        }
        if (actions.view) this.view = this.view === 'fpv' ? 'chase' : 'fpv';
        if (actions.tiltUp || actions.tiltDown) {
          this.settings.cameraTilt = Math.max(0, Math.min(60, this.settings.cameraTilt + (actions.tiltUp ? 5 : -5)));
          this.applySettings(this.settings);
        }

        // Zakłócenia WRE na sterowaniu (lekkie szarpanie drążków blisko jammera)
        this.jam = this.targets.jamIntensity(d.pos);
        const effSticks = this.jammedSticks;
        effSticks.throttle = sticks.throttle;
        effSticks.yaw = sticks.yaw;
        effSticks.pitch = sticks.pitch;
        effSticks.roll = sticks.roll;
        if (this.jam > 0.25 && d.state === 'armed') {
          const jAmt = (this.jam - 0.25) * 0.38;
          effSticks.roll += Math.sin(this.time * 23) * jAmt;
          effSticks.pitch += Math.cos(this.time * 19) * jAmt;
        }

        const wasArmed = d.state === 'armed';
        const wasCrashed = d.state === 'crashed';
        const wh = WARHEADS[this.settings.warhead];
        const isFrag = wh.id === 'frag';

        this.acc += dt;
        let steps = 0;
        let hitTriggered = false;
        while (this.acc >= PHYSICS_DT && steps < 40) {
          d.step(PHYSICS_DT, effSticks, this.settings, this.wind.current);
          this.acc -= PHYSICS_DT;
          steps++;
          if (d.state === 'armed') {
            const airHit = this.targets.checkEnemyDroneHit(d.pos, isFrag);
            if (airHit) {
              const report = this.targets.detonate(d.pos, wh, null, null, airHit);
              this.handleDetonation(report);
              hitTriggered = true;
              break;
            }
            const hit = this.targets.checkDroneHit(d.pos, d.spec.radius);
            if (hit) {
              const report = this.targets.detonate(d.pos, wh, hit.vehicle, hit.zone);
              this.handleDetonation(report);
              hitTriggered = true;
              break;
            }
          }
        }

        const lim = HALF - 5;
        if (Math.abs(d.pos.x) > lim || Math.abs(d.pos.z) > lim) {
          d.pos.x = Math.max(-lim, Math.min(lim, d.pos.x));
          d.pos.z = Math.max(-lim, Math.min(lim, d.pos.z));
          d.vel.x *= -0.3;
          d.vel.z *= -0.3;
        }

        if (!hitTriggered && wasArmed && !wasCrashed && d.state === 'crashed') {
          const report = this.targets.detonate(d.pos, wh);
          this.handleDetonation(report);
        }

        this.audio.update(
          d.motorOutput,
          Math.min(10, d.angVel.length()) / 10,
          d.vel.length(),
          d.state === 'armed',
          this.settings.volume,
        );

        this.checkMissionEnd();
      }
    }

    this.updateCamera(dt);
    this.sky.update(dt, this.camera.position, this.wind.current);
    this.model.update(d, dt);

    // sygnał, WRE i styl kamery FPV
    this.signal = this.world.signal(d.pos);
    this.jam = this.targets.jamIntensity(d.pos);
    const u = this.fpvPass.uniforms;
    u.time.value = this.time;
    let noise = Math.pow(Math.max(0, 1 - this.signal), 2.2);
    const inReplayView = Boolean(this.replay && this.replay.timer >= 0.45);
    if (this.replay) {
      noise = this.replay.timer < 0.45 ? 1 : 0.03;
    } else if (d.state === 'crashed') {
      noise = 1;
    }
    if (!this.replay && this.view === 'chase') noise = d.state === 'crashed' ? 0.3 : 0;
    u.noise.value = noise;
    u.jam.value = inReplayView || this.view === 'chase' ? 0 : this.jam;
    u.chunky.value = !inReplayView && this.view === 'fpv' ? 1.0 : 0.0;

    // słońce i cienie podążają za kamerą / celem
    const focus = this.replay ? this.replay.focus : d.pos;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).addScaledVector(SUN_DIR, 200);

    const home = this.world.antenna;
    const toHome = Math.atan2(-(home.x - d.pos.x), -(home.z - d.pos.z));
    const dronesLeft = this.mission.droneStock > 0 ? Math.max(0, this.mission.droneStock - this.dronesUsed) : -1;
    const timeRemaining = this.mission.timeLimit > 0 ? Math.max(0, this.mission.timeLimit - this.missionElapsed) : 0;

    this.osd.update({
      state: d.state,
      mode: this.settings.mode.toUpperCase(),
      throttle: sticks.throttle,
      voltage: d.cellVoltage * d.spec.cells,
      cellVoltage: d.cellVoltage,
      mah: d.usedMah,
      speedKmh: d.vel.length() * 3.6,
      altitude: d.pos.y - this.world.home.y,
      homeDist: Math.hypot(home.x - d.pos.x, home.z - d.pos.z),
      homeAngle: d.heading - toHome,
      signal: this.signal,
      jam: this.jam,
      windSpeed: this.wind.speed,
      windRelAngle: d.heading - this.wind.angle,
      flightTime: d.flightTime,
      timeRemaining,
      fps: this.fps,
      input: this.input.source === 'gamepad' ? 'PAD' : 'KLAWIATURA',
      view: this.replay ? 'POWTÓRKA' : this.view === 'fpv' ? 'FPV' : 'KAMERA ZEWN.',
      tilt: this.settings.cameraTilt,
      frame: (DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7).shortName,
      warhead: WARHEADS[this.settings.warhead].shortName,
      inCover: this.inCover,
      spotted: this.spotted,
      targetsDestroyed: this.targets.objectivesDone,
      targetsTotal: this.targets.objectivesTotal,
      dronesLeft,
      replayTitle: inReplayView && this.replay ? this.replay.title : '',
      replaySub: inReplayView && this.replay ? this.replay.sub : '',
    });

    this.osd.updateMarkers(
      this.camera,
      this.targets.vehicles,
      this.targets.enemyDrones,
      d.pos,
      !this.paused && !this.replay && this.settings.targetMarkers,
    );

    this.composer.render();
  };

  private updateCamera(dt: number): void {
    const d = this.drone;
    const cam = this.camera;

    if (this.replay && this.replay.timer >= 0.45) {
      this.model.group.visible = false;
      const f = this.replay.focus;
      const dist = 17;
      const x = f.x + Math.cos(this.replay.angle) * dist;
      const z = f.z + Math.sin(this.replay.angle) * dist;
      const y = Math.max(f.y + 7, this.world.heightAt(x, z) + 4);
      cam.position.set(x, y, z);
      cam.up.set(0, 1, 0);
      cam.lookAt(f);
      return;
    }

    this.model.group.visible = this.view === 'chase';
    if (this.view === 'fpv') {
      cam.position.set(0, 0.02, -0.07).applyQuaternion(d.quat).add(d.pos);
      this.tiltQ.setFromAxisAngle(new THREE.Vector3(1, 0, 0), (this.settings.cameraTilt * Math.PI) / 180);
      cam.quaternion.copy(d.quat).multiply(this.tiltQ);
    } else {
      const h = d.heading;
      const target = new THREE.Vector3(Math.sin(h) * 1.6, 0.5, Math.cos(h) * 1.6).add(d.pos);
      this.chasePos.lerp(target, 1 - Math.exp(-dt * 5));
      const gy = this.world.heightAt(this.chasePos.x, this.chasePos.z) + 0.3;
      if (this.chasePos.y < gy) this.chasePos.y = gy;
      cam.position.copy(this.chasePos);
      cam.up.set(0, 1, 0);
      cam.lookAt(d.pos);
    }
  }
}
