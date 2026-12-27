import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOOP_RAYCAST } from './sceneUtils';
import type { SceneTheme } from './themes';

const SKY_QUAD_GEOM = new THREE.PlaneGeometry(2, 2);

const SKY_VERTEX_SHADER =
  'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,.9999,1.);}';

const SKY_FRAGMENT_SHADER =
  'uniform vec3 uTop,uBottom,uVig,uCel,uMtnFar,uMtnNear;uniform float uGrain,uVigStr,uCelOp,uMtnOp,uAspect,uAz,uTime;varying vec2 vUv;float h12(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}void main(){vec3 c=mix(uBottom,uTop,smoothstep(0.,1.,vUv.y));c+=(uTop-uBottom)*exp(-length((vUv-vec2(.5,.46))*vec2(1.05,1.4))*2.)*.12;vec2 sunCenter=vec2(.72-sin(uAz*.45)*.05,.78);vec2 sd=(vUv-sunCenter)*vec2(uAspect,1.);float sr=length(sd);float disc=smoothstep(.105,.092,sr);float halo=exp(-sr*5.5)*.32;c=mix(c,uCel,clamp((disc*.85+halo)*uCelOp,0.,.55));float xFar=vUv.x*5.2+uAz*.32;float rFar=.175+.038*sin(xFar)+.022*sin(xFar*2.3+1.4)+.012*cos(xFar*4.1-.7);float farMask=smoothstep(rFar+.016,rFar-.006,vUv.y)*smoothstep(0.,.14,vUv.y);c=mix(c,uMtnFar,farMask*uMtnOp*.78);float xNear=vUv.x*6.4+uAz*.48+1.3;float rNear=.115+.028*sin(xNear)+.016*cos(xNear*2.7+.9)+.009*sin(xNear*5.1);float nearMask=smoothstep(rNear+.014,rNear-.005,vUv.y)*smoothstep(0.,.1,vUv.y);c=mix(c,uMtnNear,nearMask*uMtnOp);float cloudX=vUv.x*3.6+uAz*.22+uTime*.018;float band1=exp(-pow((vUv.y-.145-.012*sin(cloudX*2.1))/.032,2.))*(.55+.45*sin(cloudX*1.7+.8));float band2=exp(-pow((vUv.y-.225-.01*cos(cloudX*1.6+2.2))/.026,2.))*(.5+.5*cos(cloudX*2.3-.5));c=mix(c,mix(uTop,vec3(1.),.22),clamp((band1*.12+band2*.08),0.,.16));float vig=smoothstep(.42,1.18,length((vUv-.5)*vec2(1.06,1.12)));c=mix(c,uVig,vig*uVigStr);float f=(sin(vUv.y*420.+sin(vUv.x*18.)*1.4)*.5+sin(vUv.x*310.+sin(vUv.y*14.)*1.2)*.35)*.22+(h12(floor(gl_FragCoord.xy*.5))-.5)*.65;gl_FragColor=vec4(clamp(c+f*uGrain,0.,1.),1.);\n#include <colorspace_fragment>\n}';

/**
 * Full-screen procedural ukiyo-e washi paper backdrop with subtle vignette,
 * theme-reactive celestial disc (sun/sunset/moon), and azimuth-parallax distant ink mountains.
 */
export function WashiSkyBackdrop({
  theme,
  cameraAzimuthRef,
  deterministicMode,
}: {
  theme: SceneTheme;
  cameraAzimuthRef: { current: number };
  deterministicMode: boolean;
}) {
  const { size } = useThree();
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

  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    material.uniforms.uAz!.value = cameraAzimuthRef.current;
    material.uniforms.uTime!.value = deterministicMode ? 0 : clock.getElapsedTime();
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
