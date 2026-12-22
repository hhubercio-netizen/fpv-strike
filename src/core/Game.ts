import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { loadSettings, saveSettings, type Settings } from './settings';
import type { AiObservation } from '../ai/AiBridge';
import { Input, type Sticks } from '../input/Input';
import { Drone } from '../drone/Drone';
import { DRONE_FRAMES, FRAME_ORDER } from '../drone/frames';
import { DroneModel } from '../drone/DroneModel';
import { PayloadRig } from '../drone/PayloadRig';
import { World, HALF } from '../world/World';
import { Sky } from '../world/Sky';
import { Wind } from '../world/Wind';
import { MAPS, type MapId } from '../maps/maps';
import { FpvShader } from '../fx/FpvShader';
import { Effects } from '../fx/Effects';
import { Tracers } from '../fx/Tracers';
import { Osd } from '../ui/Osd';
import { Menu } from '../ui/Menu';
import { MotorAudio } from '../audio/MotorAudio';
import { TargetManager, type DetonationReport } from '../entities/TargetManager';
import { WARHEADS, WARHEAD_ORDER, buildDroneSpec, warheadWithBonus } from '../combat/warheads';
import { BombSystem } from '../combat/BombSystem';
import { FlightGates } from '../missions/FlightGates';
import { MISSIONS, evaluateMission, saveMissionResult } from '../missions/MissionManager';
import type { MissionDef } from '../missions/types';
import type { Vehicle } from '../entities/Vehicle';
import {
  addCredits,
  droneBounty,
  getUpgradeBonuses,
  loadWorkshop,
  vehicleBounty,
  type WorkshopState,
} from '../save/workshop';

const PHYSICS_DT = 1 / 240;
const SUN_DIR = new THREE.Vector3(0.58, 0.62, 0.42).normalize();
const _tmp = new THREE.Vector3();
const _prevPos = new THREE.Vector3();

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
  private hemi: THREE.HemisphereLight;

  private settings: Settings = loadSettings();
  private workshop: WorkshopState = loadWorkshop();
  private currentMapId: MapId = 'steppe';
  private world: World;
  private sky: Sky;
  private wind = new Wind();
  private targets: TargetManager;
  private bombs = new BombSystem();
  private gates = new FlightGates();
  private effects = new Effects();
  private tracers = new Tracers();
  private drone: Drone;
  private model = new DroneModel();
  private payloadRig = new PayloadRig();
  private input: Input;
  private osd: Osd;
  private menu: Menu;
  private audio = new MotorAudio();

  private mission: MissionDef = MISSIONS[0];
  private activeMapOverride: MapId | undefined;
  private missionElapsed = 0;
  private dronesUsed = 0;
  private missionCredits = 0;
  private missionEnded = false;
  private crashDelay = 0;
  private lastLossReason = '';

  private view: 'fpv' | 'chase' = 'fpv';
  private dropCam = false;
  private visionMode: 'normal' | 'thermal' | 'nvg' = 'normal';
  private fiberUsed = 0;
  private bombsLeft = 0;
  private droneHitsTaken = 0;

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
  private aiEnabled = false;
  private aiAction: Sticks = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const m0 = MAPS.steppe;
    // Środowisko odbić (PMREM) dla realistycznego połysku metalu, szyb pojazdów i wody
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.scene.background = new THREE.Color(m0.fogColor);
    this.scene.fog = new THREE.Fog(m0.fogColor, m0.fogNear, m0.fogFar);
    this.hemi = new THREE.HemisphereLight(m0.hemiSky, m0.hemiGround, m0.hemiIntensity);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff1d6, m0.sunIntensity);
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
    // Widoczny ładunek + miedziane ząbki zapalnika u dołu kamery FPV
    this.camera.add(this.payloadRig.group);
    this.scene.add(this.camera);
    this.payloadRig.setWarhead(this.settings.warhead);

    this.sky = new Sky(SUN_DIR, m0.sky);
    this.scene.add(this.sky.group);

    this.world = new World('steppe');
    this.scene.add(this.world.group);

    this.targets = new TargetManager(this.world);
    this.scene.add(this.targets.group);
    this.scene.add(this.bombs.group);
    this.scene.add(this.gates.group);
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
    this.menu = new Menu(container, this.settings, this.workshop, {
      onStart: (m, overrideMap) => this.startMission(m, overrideMap),
      onResume: () => this.resume(),
      onRestart: () => this.startMission(this.mission, this.activeMapOverride),
      onDeploy: () => {
        this.respawn();
        this.resume();
        this.osd.flash(`GOTOWY: ${this.currentFrame().shortName} | ${this.currentWarhead().shortName}`, 1.4);
      },
      onExitToMenu: () => {
        this.started = false;
        this.paused = true;
        this.audio.mute();
        this.menu.showMain();
      },
      onChange: (s) => this.applySettings(s),
      onWorkshopChange: () => {
        this.drone.spec = this.currentSpec();
        if (this.drone.state === 'disarmed') {
          this.bombsLeft = this.currentBombsMax();
        }
      },
    });

    this.applyGraphics();
    this.setupMission(MISSIONS[1] ?? MISSIONS[0]);
    this.exposeAiBridge();

    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.loop);
  }

  private exposeAiBridge(): void {
    window.__fpvAI = {
      setEnabled: (on: boolean) => {
        this.aiEnabled = on;
      },
      setAction: (s: Sticks) => {
        this.aiAction.throttle = Math.max(0, Math.min(1, s.throttle));
        this.aiAction.yaw = Math.max(-1, Math.min(1, s.yaw));
        this.aiAction.pitch = Math.max(-1, Math.min(1, s.pitch));
        this.aiAction.roll = Math.max(-1, Math.min(1, s.roll));
      },
      getObservation: (): AiObservation => {
        const d = this.drone;
        const h = this.world.home;
        let bestDist = Infinity;
        let bestRel: [number, number, number] | null = null;
        for (const v of this.targets.vehicles) {
          if (v.state === 'destroyed') continue;
          const c = v.getWorldCenter(_tmp);
          const dist = c.distanceTo(d.pos);
          if (dist < bestDist) {
            bestDist = dist;
            bestRel = [c.x - d.pos.x, c.y - d.pos.y, c.z - d.pos.z];
          }
        }
        for (const ed of this.targets.enemyDrones) {
          if (ed.destroyed || ed.reachedTarget) continue;
          const dist = ed.pos.distanceTo(d.pos);
          if (dist < bestDist) {
            bestDist = dist;
            bestRel = [ed.pos.x - d.pos.x, ed.pos.y - d.pos.y, ed.pos.z - d.pos.z];
          }
        }
        const ng = this.gates.nextGate;
        if (ng) {
          const dist = ng.pos.distanceTo(d.pos);
          if (dist < bestDist) {
            bestDist = dist;
            bestRel = [ng.pos.x - d.pos.x, ng.pos.y - d.pos.y, ng.pos.z - d.pos.z];
          }
        }
        return {
          pos: [d.pos.x - h.x, d.pos.y - h.y, d.pos.z - h.z],
          agl: d.pos.y - this.world.heightAt(d.pos.x, d.pos.z),
          vel: [d.vel.x, d.vel.y, d.vel.z],
          quat: [d.quat.x, d.quat.y, d.quat.z, d.quat.w],
          angVel: [d.angVel.x, d.angVel.y, d.angVel.z],
          wind: [this.wind.current.x, this.wind.current.z],
          nearestTargetRel: bestRel,
          nearestTargetDist: Number.isFinite(bestDist) ? bestDist : -1,
          state: d.state,
          objectivesDone: this.targets.objectivesDone + this.gates.passedCount,
          objectivesTotal: this.targets.objectivesTotal + this.gates.total,
        };
      },
      reset: (autoArm = true) => {
        this.respawn();
        if (autoArm) {
          this.drone.throttle = 0;
          this.drone.tryArm();
        }
      },
      startMission: (id: string) => {
        const m = MISSIONS.find((x) => x.id === id);
        if (!m) return false;
        this.startMission(m);
        return true;
      },
    };
  }

  private bonuses() {
    return getUpgradeBonuses(this.workshop.levels);
  }

  private currentFrame() {
    return DRONE_FRAMES[this.settings.frame] ?? DRONE_FRAMES.fpv7;
  }

  private currentBombsMax(): number {
    const base = this.currentFrame().bombCount ?? 0;
    return base > 0 ? base + this.bonuses().extraBombs : 0;
  }

  private currentFiberMax(): number {
    const base = this.currentFrame().fiberMaxMeters ?? 0;
    return base > 0 ? base + this.bonuses().fiberBonusMeters : 0;
  }

  private currentSpec() {
    const f = this.currentFrame();
    const w = WARHEADS[this.settings.warhead] ?? WARHEADS.heat;
    return buildDroneSpec(f, w, this.bonuses());
  }

  private currentWarhead() {
    const w = WARHEADS[this.settings.warhead] ?? WARHEADS.heat;
    return warheadWithBonus(w, this.bonuses().damageMult);
  }

  private applyGraphics(): void {
    const q = this.settings.graphicsQuality ?? 'high';
    const maxPr = q === 'low' ? 1.0 : q === 'medium' ? 1.25 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, maxPr));
    const wantShadows = this.settings.shadows && q !== 'low';
    if (this.renderer.shadowMap.enabled !== wantShadows) {
      this.renderer.shadowMap.enabled = wantShadows;
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
    }
    this.resize();
  }

  private loadMap(mapId: MapId): void {
    const def = MAPS[mapId] ?? MAPS.steppe;
    if (mapId !== this.currentMapId) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = new World(mapId);
      this.scene.add(this.world.group);
      this.drone.setEnvironment(this.world);
      this.targets.setWorld(this.world);
      this.currentMapId = mapId;
    }
    this.scene.background = new THREE.Color(def.fogColor);
    this.scene.fog = new THREE.Fog(def.fogColor, def.fogNear, def.fogFar);
    this.hemi.color.setHex(def.hemiSky);
    this.hemi.groundColor.setHex(def.hemiGround);
    this.hemi.intensity = def.hemiIntensity;
    this.sun.intensity = def.sunIntensity;
    this.sky.setPalette(def.sky);
  }

  private setupMission(m: MissionDef, overrideMap?: MapId): void {
    this.activeMapOverride = overrideMap;
    const targetMap = overrideMap ?? m.mapId;
    this.loadMap(targetMap);
    this.mission = m;
    this.missionElapsed = 0;
    this.dronesUsed = 0;
    this.missionCredits = 0;
    this.missionEnded = false;
    this.crashDelay = 0;
    this.lastLossReason = '';
    this.bombs.clear();
    this.wind.configure(m.windSpeed, m.windDirDeg);
    this.targets.loadMission(m);

    if (m.gates && m.gates.length > 0) {
      this.gates.load(m.gates, this.world.home, (x, z) => this.world.heightAt(x, z));
    } else {
      this.gates.clear();
    }

    this.visionMode = m.thermal || MAPS[targetMap].night ? 'thermal' : 'normal';
    this.targets.setThermal(this.visionMode === 'thermal');
    this.osd.clearMarkers();
    this.respawn();
  }

  private startMission(m: MissionDef, overrideMap?: MapId): void {
    this.setupMission(m, overrideMap);
    this.resume();
    this.osd.flash(m.title.toUpperCase(), 2.2);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.input.setSettings(s);
    this.drone.spec = this.currentSpec();
    this.payloadRig.setWarhead(s.warhead);
    if (this.drone.state === 'disarmed') {
      this.bombsLeft = this.currentBombsMax();
    }
    this.camera.fov = s.fov;
    this.camera.updateProjectionMatrix();
    this.applyGraphics();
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

  private pauseContext(reason?: string) {
    const dronesLeft = this.mission.droneStock > 0 ? Math.max(0, this.mission.droneStock - this.dronesUsed) : -1;
    return {
      missionTitle: this.mission.title,
      objectivesDone: this.targets.objectivesDone + this.gates.passedCount,
      objectivesTotal: this.targets.objectivesTotal + this.gates.total,
      dronesLeft,
      reason,
    };
  }

  private pause(): void {
    this.paused = true;
    this.audio.mute();
    this.menu.showPause(this.pauseContext());
  }

  private openPostDeathDeploy(reason: string): void {
    if (this.checkMissionEnd()) return;
    this.paused = true;
    this.audio.mute();
    this.menu.showDeploy(this.pauseContext(reason));
  }

  private respawn(): void {
    const w = this.world;
    const p = w.home.clone();
    p.y = w.heightAt(p.x, p.z) + this.drone.spec.radius * 0.5 + 0.02;
    this.drone.spec = this.currentSpec();
    this.payloadRig.setWarhead(this.settings.warhead);
    this.drone.reset(p, w.homeYaw);
    this.input?.resetKeyboardThrottle();
    this.acc = 0;
    this.replay = null;
    this.crashDelay = 0;
    this.dropCam = false;
    this.fiberUsed = 0;
    this.bombsLeft = this.currentBombsMax();
    this.droneHitsTaken = 0;
    this.chasePos.copy(p).add(new THREE.Vector3(0, 1, 2));
  }

  private awardKillCredits(report: DetonationReport): number {
    let earned = 0;
    if (report.interceptedDrone) {
      earned += droneBounty(report.interceptedDrone.kind);
    }
    if (report.directTarget && report.directResult) {
      if (report.directResult.prevState !== 'destroyed' && report.directResult.nextState === 'destroyed') {
        earned += vehicleBounty(report.directTarget.def.kind);
      }
    }
    for (const sh of report.splashHits) {
      if (sh.result.prevState !== 'destroyed' && sh.result.nextState === 'destroyed') {
        earned += vehicleBounty(sh.vehicle.def.kind);
      }
    }
    if (earned > 0) {
      this.missionCredits += earned;
      addCredits(this.workshop, earned);
    }
    return earned;
  }

  private handleBombDetonation(report: DetonationReport): void {
    const earned = this.awardKillCredits(report);
    const crTxt = earned > 0 ? ` (+${earned} CR)` : '';
    let blastScale = 1.15;
    if (report.directTarget && report.directResult) {
      const v = report.directTarget;
      const r = report.directResult;
      if (r.nextState === 'destroyed') {
        blastScale = Math.max(blastScale, v.def.deathBlastScale);
        this.osd.flash(`GRANAT ZNISZCZYŁ: ${v.def.name}!${crTxt}`, 2.5);
      } else {
        const hpPct = Math.round((r.hpAfter / r.maxHp) * 100);
        this.osd.flash(`TRAFIENIE GRANATEM: ${v.def.name} (${hpPct}% HP)`, 2.2);
      }
    } else if (report.splashHits.length > 0) {
      const best = report.splashHits[0];
      if (best.result.nextState === 'destroyed') {
        blastScale = Math.max(blastScale, best.vehicle.def.deathBlastScale);
        this.osd.flash(`ODŁAMKI GRANATU ZNISZCZYŁY: ${best.vehicle.def.name}!${crTxt}`, 2.5);
      } else {
        this.osd.flash(`ODŁAMKI GRANATU: ${best.vehicle.def.name} (-${best.result.damage} HP)`, 2.0);
      }
    }
    this.effects.explode(report.point, blastScale);
    this.audio.explode(blastScale);
  }

  private handleDetonation(report: DetonationReport): void {
    const earned = this.awardKillCredits(report);
    const crTxt = earned > 0 ? ` • +${earned} CR` : '';
    const wh = this.currentWarhead();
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
      sub = `Zestrzelenie w powietrzu (${wh.shortName})${crTxt} • ✕ / SPACJA = nowy dron`;
    } else if (report.directTarget && report.directResult) {
      const v: Vehicle = report.directTarget;
      const r = report.directResult;
      const hpPct = Math.round((r.hpAfter / r.maxHp) * 100);
      focusPos = v.getWorldCenter(new THREE.Vector3());
      if (r.nextState === 'destroyed') {
        blastScale = Math.max(blastScale, v.def.deathBlastScale);
        title = `ZNISZCZONO: ${v.def.name}!`;
        sub = `Trafienie: ${r.zoneLabel} (-${r.damage} HP)${crTxt} • ✕ / SPACJA = nowy dron`;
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
      this.lastLossReason = title;
      this.replay = {
        timer: 0,
        duration: 3.4,
        focus: focusPos,
        angle: Math.random() * Math.PI * 2,
        title,
        sub,
      };
    } else {
      this.lastLossReason = `DETONACJA GŁOWICY (${wh.shortName})`;
      this.crashDelay = 1.25;
      this.osd.flash(`DETONACJA (${wh.shortName}) — wybór kolejnego drona...`, 1.4);
    }
  }

  private checkMissionEnd(): boolean {
    if (this.missionEnded || this.replay) return this.missionEnded;
    const objectivesDone = this.targets.objectivesDone + this.gates.passedCount;
    const objectivesTotal = this.targets.objectivesTotal + this.gates.total;
    const outcome = evaluateMission({
      mission: this.mission,
      objectivesDone,
      objectivesTotal,
      dronesUsed: this.dronesUsed,
      elapsedSec: this.missionElapsed,
      escapedCount: this.targets.escapedCount,
      baseHitCount: this.targets.baseHitCount,
    });
    if (outcome.status !== 'playing') {
      this.missionEnded = true;
      this.paused = true;
      this.audio.mute();
      if (outcome.status === 'won') {
        const winBonus = 350 + outcome.stars * 150;
        this.missionCredits += winBonus;
        addCredits(this.workshop, winBonus);
      }
      saveMissionResult(this.mission.id, outcome);
      this.menu.showResult(this.mission, outcome, this.missionCredits);
      return true;
    }
    return false;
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
    const sticks = this.aiEnabled ? this.aiAction : this.input.sticks;
    const d = this.drone;
    const frame = this.currentFrame();
    const bon = this.bonuses();
    const fiberMax = this.currentFiberMax();
    const bombsMax = this.currentBombsMax();

    if (actions.menu) {
      if (this.paused) {
        if (this.started && !this.missionEnded && (this.menu.page === 'pause' || this.menu.page === 'deploy')) {
          if (this.menu.page === 'deploy') this.respawn();
          this.resume();
        }
      } else this.pause();
    }
    // Na ekranie wyboru drona po śmierci: ✕ / Spacja natychmiast wypuszcza drona!
    if (this.paused && this.menu.page === 'deploy' && actions.arm) {
      this.respawn();
      this.resume();
      this.osd.flash(`GOTOWY: ${this.currentFrame().shortName} | ${this.currentWarhead().shortName}`, 1.4);
    }
    this.menu.updateLive(this.input.getGamepad(), sticks);

    if (!this.paused) {
      this.missionElapsed += dt;
      this.wind.update(dt);
      this.effects.update(dt);
      this.tracers.update(dt);
      this.updateVehicles(dt);

      // Spadające granaty z bombowca
      const bombReps = this.bombs.update(dt, this.world, this.targets, this.wind.current);
      for (const rep of bombReps) this.handleBombDetonation(rep);

      const aiRes = this.targets.updateAI(dt, d.pos, d.vel.length(), d.state === 'armed', this.tracers);
      this.inCover = aiRes.inCover;
      this.spotted = aiRes.spotted;
      if (aiRes.droneShotDown && d.state === 'armed' && !this.replay) {
        this.droneHitsTaken++;
        if (this.droneHitsTaken < bon.maxMgHits) {
          d.vel.x += (Math.random() - 0.5) * 4;
          d.vel.z += (Math.random() - 0.5) * 4;
          d.angVel.z += (Math.random() - 0.5) * 3.5;
          this.audio.crash();
          this.osd.flash(`DRAŚNIĘTY Z KM (${this.droneHitsTaken}/${bon.maxMgHits})! UNIKAJ OSTRZAŁU!`, 2.2);
        } else {
          d.state = 'crashed';
          d.vel.set(0, 0, 0);
          d.motorOutput = 0;
          this.dronesUsed++;
          this.effects.explode(d.pos, 0.7);
          this.audio.crash();
          this.lastLossReason = 'DRON STRĄCONY PRZEZ OSTRZAŁ KM';
          this.crashDelay = 1.25;
          this.osd.flash('STRĄCONY PRZEZ OSTRZAŁ KM!', 1.5);
        }
      }

      if (actions.thermal) {
        this.visionMode =
          this.visionMode === 'normal' ? 'thermal' : this.visionMode === 'thermal' ? 'nvg' : 'normal';
        this.targets.setThermal(this.visionMode === 'thermal');
        const lbl =
          this.visionMode === 'thermal'
            ? 'TERMOWIZJA (WHITE-HOT)'
            : this.visionMode === 'nvg'
              ? 'NOKTOWIZJA (NVG)'
              : 'KAMERA DZIENNA';
        this.osd.flash(lbl, 1.4);
      }

      if (actions.dropCam) {
        this.dropCam = !this.dropCam;
        this.osd.flash(this.dropCam ? 'KAMERA ZRZUTU (W DÓŁ)' : 'KAMERA FPV (PRZÓD)', 1.2);
      }

      if (actions.dropBomb && d.state === 'armed' && !this.replay) {
        if (bombsMax <= 0) {
          this.osd.flash('TEN DRON NIE MA ZRZUTU – WYBIERZ BOMBOWCA (F)', 1.8);
        } else if (this.bombsLeft <= 0) {
          this.osd.flash('BRAK GRANATÓW – WRÓĆ NA START (R / ○)', 1.8);
        } else {
          this.bombsLeft--;
          this.bombs.drop(d.pos.clone().add(new THREE.Vector3(0, -0.3, 0)), d.vel);
          this.osd.flash(`ZRZUT GRANATU! POZOSTAŁO: ${this.bombsLeft}/${bombsMax}`, 1.2);
        }
      }

      if (actions.frame) {
        if (d.state === 'armed') {
          this.osd.flash('ROZBRÓJ DRONA ABY ZMIENIĆ RAMĘ', 1.5);
        } else {
          const idx = (FRAME_ORDER.indexOf(this.settings.frame) + 1) % FRAME_ORDER.length;
          this.settings.frame = FRAME_ORDER[idx];
          this.applySettings(this.settings);
          const nf = this.currentFrame();
          this.osd.flash(`DRON: ${nf.name}`, 1.8);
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
          this.replay = null;
          this.openPostDeathDeploy(this.lastLossReason || 'WYBIERZ KOLEJNEGO DRONA');
        }
        this.audio.update(0, 0, 0, false, this.settings.volume);
      } else if (this.crashDelay > 0) {
        this.crashDelay -= dt;
        if (actions.arm || actions.respawn || this.crashDelay <= 0) {
          this.crashDelay = 0;
          this.openPostDeathDeploy(this.lastLossReason || 'DRON ROZBITY');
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
            else this.osd.flash(`ARMED (${frame.shortName})`, 1.0);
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

        // Zakłócenia WRE (dron światłowodowy jest całkowicie odporny; ulepszenie VTX osłabia WRE!)
        this.jam = fiberMax > 0 ? 0 : this.targets.jamIntensity(d.pos) * bon.jamResistance;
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
        const wh = this.currentWarhead();
        const isFrag = wh.id === 'frag';

        this.acc += dt;
        let steps = 0;
        let hitTriggered = false;
        while (this.acc >= PHYSICS_DT && steps < 40) {
          _prevPos.copy(d.pos);
          d.step(PHYSICS_DT, effSticks, this.settings, this.wind.current);
          if (d.state === 'armed' && fiberMax > 0) {
            this.fiberUsed += d.pos.distanceTo(_prevPos);
            if (this.fiberUsed >= fiberMax) {
              d.state = 'crashed';
              d.vel.set(0, 0, 0);
              d.motorOutput = 0;
              this.dronesUsed++;
              this.audio.crash();
              this.lastLossReason = `ZERWANO ŚWIATŁOWÓD (${fiberMax} m)`;
              this.crashDelay = 1.25;
              this.osd.flash(`ZERWANO ŚWIATŁOWÓD (${fiberMax} m)!`, 1.5);
              hitTriggered = true;
              break;
            }
          }
          this.acc -= PHYSICS_DT;
          steps++;
          if (d.state === 'armed') {
            if (this.gates.total > 0) {
              const passed = this.gates.check(d.pos);
              if (passed > 0) {
                this.osd.flash(`BRAMKA ${passed}/${this.gates.total} ZALICZONA!`, 1.4);
              }
            }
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

    // sygnał, WRE, termowizja i styl kamery FPV
    this.signal = fiberMax > 0 ? 1.0 : this.world.signal(d.pos, bon.signalRangeMeters);
    this.jam = fiberMax > 0 ? 0 : this.targets.jamIntensity(d.pos) * bon.jamResistance;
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
    u.chunky.value = !inReplayView && this.view === 'fpv' && this.settings.fpvStyle !== 'clean' ? 1.0 : 0.0;
    u.thermal.value = inReplayView ? 0.0 : this.visionMode === 'nvg' ? 2.0 : this.visionMode === 'thermal' ? 1.0 : 0.0;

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
      view: this.replay ? 'POWTÓRKA' : this.dropCam ? 'KAMERA ZRZUTU' : this.view === 'fpv' ? 'FPV' : 'KAMERA ZEWN.',
      tilt: this.settings.cameraTilt,
      frame: frame.shortName,
      warhead: WARHEADS[this.settings.warhead].shortName,
      inCover: this.inCover,
      spotted: this.spotted,
      visionMode: this.visionMode,
      dropCam: this.dropCam && this.view === 'fpv' && !this.replay,
      fiberUsed: this.fiberUsed,
      fiberMax,
      bombsLeft: this.bombsLeft,
      bombsMax,
      gatesPassed: this.gates.passedCount,
      gatesTotal: this.gates.total,
      targetsDestroyed: this.targets.objectivesDone,
      targetsTotal: this.targets.objectivesTotal,
      dronesLeft,
      replayTitle: inReplayView && this.replay ? this.replay.title : '',
      replaySub: inReplayView && this.replay ? this.replay.sub : '',
    });

    const showPayload =
      this.view === 'fpv' && !this.dropCam && !inReplayView && d.state !== 'crashed' && !this.paused;
    this.payloadRig.group.visible = showPayload;
    if (showPayload) {
      const vib = d.state === 'armed' ? Math.sin(this.time * 95) * 0.0006 * (0.3 + d.motorOutput) : 0;
      this.payloadRig.group.position.set(0, vib, 0);
    }

    this.osd.updateMarkers(
      this.camera,
      this.targets.vehicles,
      this.targets.enemyDrones,
      d.pos,
      !this.paused && !this.replay && this.settings.targetMarkers,
      this.gates.nextGate,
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
      if (this.dropCam) {
        // Stabilizowana kamera zrzutu patrząca prosto w dół pod drona
        cam.position.copy(d.pos).add(new THREE.Vector3(0, -0.15, 0));
        const h = d.heading;
        cam.up.set(-Math.sin(h), 0, -Math.cos(h));
        cam.lookAt(d.pos.x, d.pos.y - 20, d.pos.z);
        return;
      }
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
