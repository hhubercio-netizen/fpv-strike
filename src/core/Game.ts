import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadSettings, saveSettings, type Settings } from './settings';
import { Input } from '../input/Input';
import { Drone, SPEC_5INCH } from '../drone/Drone';
import { DroneModel } from '../drone/DroneModel';
import { World, HALF } from '../world/World';
import { FpvShader } from '../fx/FpvShader';
import { Osd } from '../ui/Osd';
import { Menu } from '../ui/Menu';
import { MotorAudio } from '../audio/MotorAudio';

const PHYSICS_DT = 1 / 240;
const SUN_DIR = new THREE.Vector3(0.45, 0.8, 0.35).normalize();

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private fpvPass: ShaderPass;
  private sun: THREE.DirectionalLight;

  private settings: Settings = loadSettings();
  private world: World;
  private drone: Drone;
  private model = new DroneModel();
  private input: Input;
  private osd: Osd;
  private menu: Menu;
  private audio = new MotorAudio();

  private view: 'fpv' | 'chase' = 'fpv';
  private paused = true;
  private started = false;
  private acc = 0;
  private last = performance.now();
  private time = 0;
  private signal = 1;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTime = 0;
  private chasePos = new THREE.Vector3();
  private tiltQ = new THREE.Quaternion();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = this.settings.shadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    const sky = new THREE.Color(0xaec6dd);
    this.scene.background = sky;
    this.scene.fog = new THREE.Fog(sky, 150, 1300);
    this.scene.add(new THREE.HemisphereLight(0xd6e6ff, 0x5a6a40, 1.1));
    this.sun = new THREE.DirectionalLight(0xfff1dc, 2.2);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = sc.bottom = -80;
    sc.right = sc.top = 80;
    sc.near = 1;
    sc.far = 400;
    this.sun.shadow.bias = -0.0005;
    this.scene.add(this.sun, this.sun.target);

    this.camera = new THREE.PerspectiveCamera(this.settings.fov, window.innerWidth / window.innerHeight, 0.05, 3000);

    this.world = new World();
    this.scene.add(this.world.group);
    this.scene.add(this.model.group);

    this.drone = new Drone(SPEC_5INCH, this.world);
    this.respawn();

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.fpvPass = new ShaderPass(FpvShader);
    this.composer.addPass(this.fpvPass);
    this.composer.addPass(new OutputPass());

    this.input = new Input(this.settings);
    this.osd = new Osd(container);
    this.menu = new Menu(container, this.settings, {
      onStart: () => this.resume(),
      onChange: (s) => this.applySettings(s),
    });

    window.addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame(this.loop);
  }

  private applySettings(s: Settings): void {
    this.settings = s;
    saveSettings(s);
    this.input.setSettings(s);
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
    this.drone.reset(p, w.homeYaw);
    this.input?.resetKeyboardThrottle();
    this.acc = 0;
    this.chasePos.copy(p).add(new THREE.Vector3(0, 1, 2));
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
        if (this.started) this.resume();
      } else this.pause();
    }
    this.menu.updateLive(this.input.getGamepad(), sticks);

    if (!this.paused) {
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
          else this.osd.flash('ARMED', 0.8);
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

      const wasCrashed = d.state === 'crashed';
      this.acc += dt;
      let steps = 0;
      while (this.acc >= PHYSICS_DT && steps < 40) {
        d.step(PHYSICS_DT, sticks, this.settings);
        this.acc -= PHYSICS_DT;
        steps++;
      }
      // granice mapy
      const lim = HALF - 5;
      if (Math.abs(d.pos.x) > lim || Math.abs(d.pos.z) > lim) {
        d.pos.x = Math.max(-lim, Math.min(lim, d.pos.x));
        d.pos.z = Math.max(-lim, Math.min(lim, d.pos.z));
        d.vel.x *= -0.3;
        d.vel.z *= -0.3;
      }
      if (!wasCrashed && d.state === 'crashed') {
        this.audio.crash();
        this.osd.flash(`ROZBITY (${Math.round(d.impactSpeed * 3.6)} km/h) - ✕ / SPACJA`, 4);
      }
      this.audio.update(
        d.motorOutput,
        Math.min(10, d.angVel.length()) / 10,
        d.vel.length(),
        d.state === 'armed',
        this.settings.volume,
      );
    }

    this.updateCamera(dt);
    this.model.update(d, dt);

    // sygnał i obraz
    this.signal = this.world.signal(d.pos);
    const u = this.fpvPass.uniforms;
    u.time.value = this.time;
    let noise = Math.pow(Math.max(0, 1 - this.signal), 2.2);
    if (d.state === 'crashed') noise = 1;
    if (this.view === 'chase') noise = d.state === 'crashed' ? 0.3 : 0;
    u.noise.value = noise;

    // słońce i cienie podążają za dronem
    this.sun.target.position.copy(d.pos);
    this.sun.position.copy(d.pos).addScaledVector(SUN_DIR, 200);

    const home = this.world.antenna;
    const toHome = Math.atan2(-(home.x - d.pos.x), -(home.z - d.pos.z));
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
      flightTime: d.flightTime,
      fps: this.fps,
      input: this.input.source === 'gamepad' ? 'PAD' : 'KLAWIATURA',
      view: this.view === 'fpv' ? 'FPV' : 'KAMERA ZEWN.',
      tilt: this.settings.cameraTilt,
    });

    this.composer.render();
  };

  private updateCamera(dt: number): void {
    const d = this.drone;
    const cam = this.camera;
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
