import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { finaleVisualState } from './finaleCamera';
import { NOOP_RAYCAST } from './sceneUtils';
import type { SceneTheme } from './themes';

const SKY_QUAD_GEOM = new THREE.PlaneGeometry(2, 2);
export const FINALE_DAWN_DURATION_SEC = 1.8;

const SKY_VERTEX_SHADER =
  'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,.9999,1.);}';

const SKY_FRAGMENT_SHADER =
  'uniform vec3 uTop,uBottom,uVig,uCel,uMtnFar,uMtnNear;uniform float uGrain,uVigStr,uCelOp,uMtnOp,uAspect,uAz,uTime,uFinalePhase,uDawnProgress,uTopFactor;varying vec2 vUv;float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}void main(){vec3 c=mix(uBottom,uTop,smoothstep(0.,1.,vUv.y));c+=(uTop-uBottom)*exp(-length((vUv-vec2(.5,.46))*vec2(1.05,1.4))*2.)*.12;vec2 sunCenter=vec2(.72-sin(uAz*.45)*.05,.78);vec2 sd=(vUv-sunCenter)*vec2(uAspect,1.);float sr=length(sd);float disc=smoothstep(.105,.092,sr);float halo=exp(-sr*5.5)*.32;c=mix(c,uCel,clamp((disc*.85+halo)*uCelOp,0.,.55));float xFar=vUv.x*5.2+uAz*.32;float rFar=.175+.038*sin(xFar)+.022*sin(xFar*2.3+1.4)+.012*cos(xFar*4.1-.7);float farMask=smoothstep(rFar+.016,rFar-.006,vUv.y)*smoothstep(0.,.14,vUv.y);c=mix(c,uMtnFar,farMask*uMtnOp*.78);float xNear=vUv.x*6.4+uAz*.48+1.3;float rNear=.115+.028*sin(xNear)+.016*cos(xNear*2.7+.9)+.009*sin(xNear*5.1);float nearMask=smoothstep(rNear+.014,rNear-.005,vUv.y)*smoothstep(0.,.1,vUv.y);c=mix(c,uMtnNear,nearMask*uMtnOp);float cloudX=vUv.x*3.6+uAz*.22+uTime*.018;float band1=exp(-pow((vUv.y-.145-.012*sin(cloudX*2.1))/.032,2.))*(.55+.45*sin(cloudX*1.7+.8));float band2=exp(-pow((vUv.y-.225-.01*cos(cloudX*1.6+2.2))/.026,2.))*(.5+.5*cos(cloudX*2.3-.5));c=mix(c,mix(uTop,vec3(1.),.22),clamp((band1*.12+band2*.08),0.,.16));if(uFinalePhase>.001){float dp=smoothstep(0.,1.,uDawnProgress);vec3 ecTop=vec3(.045,.072,.155);vec3 ecBot=vec3(.125,.152,.255);vec3 dwTop=vec3(.31,.38,.56);vec3 dwBot=vec3(.96,.78,.52);vec3 fc=mix(mix(ecBot,dwBot,dp),mix(ecTop,dwTop,dp),smoothstep(0.,1.,vUv.y));fc+=vec3(.98,.74,.38)*exp(-length((vUv-vec2(.5,.28))*vec2(.9,1.7))*2.1)*(.08+.42*dp);vec2 ecC=vec2(.5-sin(uAz*.35)*.06,.78+.03*dp);vec2 ed=(vUv-ecC)*vec2(uAspect,1.);float er=length(ed);vec2 st=vec2(vUv.x*uAspect,vUv.y)*26.;vec2 sg=floor(st);vec2 sf=fract(st);float sv=h12(sg);vec2 sc=vec2(.24+.52*h12(sg+17.3),.24+.52*h12(sg+41.7));float starRad=mix(.055,.11,fract(sv*97.3));float starDot=1.-smoothstep(0.,starRad,length(sf-sc));starDot*=starDot;float sp=step(.92,sv)*starDot*smoothstep(.35,.88,vUv.y)*smoothstep(.088,.145,er)*(1.-dp);float tw=.62+.38*sin(uTime*1.9+sv*37.);fc+=vec3(.96,.92,.78)*sp*tw*.9;float ring=exp(-pow((er-.088)/.013,2.))*1.05+exp(-er*7.5)*.38;float umbra=smoothstep(.084,.074,er);vec3 corona=mix(vec3(.96,.77,.4),vec3(1.,.93,.72),dp);fc=mix(fc,vec3(.03,.045,.095),umbra*(1.-dp));fc+=corona*ring*(.88+.35*dp);fc=mix(fc,vec3(1.,.96,.82),smoothstep(.095,.052,er)*dp*.82);vec3 fMtnFar=mix(vec3(.07,.09,.17),vec3(.45,.34,.36),dp);vec3 fMtnNear=mix(vec3(.04,.055,.11),vec3(.31,.23,.26),dp);fc=mix(fc,fMtnFar,farMask*.72);fc=mix(fc,fMtnNear,nearMask*.86);fc=mix(fc,mix(vec3(.85,.72,.48),vec3(1.,.9,.68),dp),clamp((band1*.13+band2*.09),0.,.2)*(.45+.55*dp));if(uTopFactor>.001){vec2 tp=(vUv-.5)*2.*vec2(max(1.,uAspect),max(1.,1./max(.25,uAspect)));float tr=length(tp);vec3 poolCore=vec3(.045,.072,.148);vec3 poolMid=vec3(.082,.118,.215);vec3 dawnRim=vec3(.74,.52,.29);vec3 dawnEdge=vec3(.93,.73,.43);vec3 sc=mix(poolCore,poolMid,smoothstep(0.,.74,tr));sc=mix(sc,dawnRim,smoothstep(.68,1.28,tr));sc=mix(sc,dawnEdge,smoothstep(1.12,1.88,tr));float ripple=sin(tr*26.-uTime*.45)*.01*exp(-tr*1.1);sc+=vec3(.18,.25,.42)*ripple;fc=mix(fc,sc,smoothstep(0.,1.,uTopFactor));}c=mix(c,fc,uFinalePhase);}float vig=smoothstep(.42,1.18,length((vUv-.5)*vec2(1.06,1.12)));float vigReduce=1.-uTopFactor*.72;c=mix(c,mix(uVig,vec3(.03,.04,.09),uFinalePhase*(1.-smoothstep(0.,1.,uDawnProgress))*.65),vig*uVigStr*vigReduce);float f=(sin(vUv.y*420.+sin(vUv.x*18.)*1.4)*.5+sin(vUv.x*310.+sin(vUv.y*14.)*1.2)*.35)*.22+(h12(floor(gl_FragCoord.xy*.5))-.5)*.65;gl_FragColor=vec4(clamp(c+f*uGrain,0.,1.),1.);\n#include <colorspace_fragment>\n}';

/**
 * Full-screen procedural ukiyo-e washi paper backdrop with subtle vignette,
 * theme-reactive celestial disc (sun/sunset/moon), azimuth-parallax distant ink mountains,
 * Grand Finale eclipse-starlight -> gilded-dawn celestial transition, and Scheme C
 * top-down gilded-dawn rim to deep-indigo mirror pool transition (`uTopFactor`).
 */
export function WashiSkyBackdrop({
  theme,
  cameraAzimuthRef,
  deterministicMode,
  isFinale = false,
  isWon = false,
  finaleShowcaseActive = false,
}: {
  theme: SceneTheme;
  cameraAzimuthRef: { current: number };
  deterministicMode: boolean;
  isFinale?: boolean;
  isWon?: boolean;
  finaleShowcaseActive?: boolean;
}) {
  const { size } = useThree();
  const dawnProgressRef = useRef(0);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: SKY_VERTEX_SHADER,
        fragmentShader: SKY_FRAGMENT_SHADER,
        uniforms: {
          uTop: { value: new THREE.Color(theme.skyTop) },
          uBottom: { value: new THREE.Color(theme.skyBottom) },
          uVig: { value: new THREE.Color(theme.skyVignette) },
          uCel: { value: new THREE.Color(theme.skyCelestialColor) },
          uMtnFar: { value: new THREE.Color(theme.skyMountainFar) },
          uMtnNear: { value: new THREE.Color(theme.skyMountainNear) },
          uGrain: { value: theme.skyGrain },
          uVigStr: { value: theme.skyVignetteStrength },
          uCelOp: { value: theme.skyCelestialOpacity },
          uMtnOp: { value: theme.skyMountainOpacity },
          uAspect: { value: Math.max(0.4, size.width / Math.max(1, size.height)) },
          uAz: { value: cameraAzimuthRef.current },
          uTime: { value: 0 },
          uFinalePhase: { value: 0 },
          uDawnProgress: { value: 0 },
          uTopFactor: { value: 0 },
        },
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    (material.uniforms.uTop!.value as THREE.Color).set(theme.skyTop);
    (material.uniforms.uBottom!.value as THREE.Color).set(theme.skyBottom);
    (material.uniforms.uVig!.value as THREE.Color).set(theme.skyVignette);
    (material.uniforms.uCel!.value as THREE.Color).set(theme.skyCelestialColor);
    (material.uniforms.uMtnFar!.value as THREE.Color).set(theme.skyMountainFar);
    (material.uniforms.uMtnNear!.value as THREE.Color).set(theme.skyMountainNear);
    material.uniforms.uGrain!.value = theme.skyGrain;
    material.uniforms.uVigStr!.value = theme.skyVignetteStrength;
    material.uniforms.uCelOp!.value = theme.skyCelestialOpacity;
    material.uniforms.uMtnOp!.value = theme.skyMountainOpacity;
  }, [material, theme]);

  useEffect(() => {
    material.uniforms.uAspect!.value = Math.max(0.4, size.width / Math.max(1, size.height));
  }, [material, size.width, size.height]);

  useEffect(() => {
    if (finaleShowcaseActive) {
      material.uniforms.uFinalePhase!.value = 1;
      material.uniforms.uDawnProgress!.value = finaleVisualState.dawnProgress;
      material.uniforms.uTopFactor!.value = finaleVisualState.topFactor;
      return;
    }
    if (!isFinale || !isWon || deterministicMode) {
      dawnProgressRef.current = 0;
      material.uniforms.uDawnProgress!.value = 0;
    }
    material.uniforms.uTopFactor!.value = 0;
    material.uniforms.uFinalePhase!.value = isFinale && !deterministicMode ? 1 : 0;
  }, [material, isFinale, isWon, deterministicMode, finaleShowcaseActive]);

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }, delta) => {
    material.uniforms.uAz!.value = cameraAzimuthRef.current;
    material.uniforms.uTime!.value = deterministicMode ? 0 : clock.getElapsedTime();

    if (finaleShowcaseActive || finaleVisualState.active) {
      material.uniforms.uFinalePhase!.value = 1;
      material.uniforms.uDawnProgress!.value = finaleVisualState.dawnProgress;
      material.uniforms.uTopFactor!.value = finaleVisualState.topFactor;
      return;
    }

    material.uniforms.uTopFactor!.value = 0;
    const finaleActive = isFinale && !deterministicMode;
    material.uniforms.uFinalePhase!.value = finaleActive ? 1 : 0;
    if (finaleActive && isWon) {
      const clampedDelta = Math.min(delta, 0.05);
      dawnProgressRef.current = Math.min(
        1,
        dawnProgressRef.current + clampedDelta / FINALE_DAWN_DURATION_SEC,
      );
      material.uniforms.uDawnProgress!.value = dawnProgressRef.current;
    } else {
      dawnProgressRef.current = 0;
      material.uniforms.uDawnProgress!.value = 0;
    }
  });

  return (
    <mesh
      geometry={SKY_QUAD_GEOM}
      material={material}
      frustumCulled={false}
      raycast={NOOP_RAYCAST}
      renderOrder={-1000}
      name="washi-sky-backdrop"
    />
  );
}
