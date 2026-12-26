import { getContactShadowTexture, SHARED_UNIT_PLANE_GEOM } from './proceduralMaterials';
import { NOOP_RAYCAST } from './sceneUtils';
import type { SceneTheme } from './themes';

export function ContactShadow({
  theme,
  size = 1.05,
  y = 0.004,
  opacityScale = 1,
}: {
  theme: SceneTheme;
  size?: number;
  y?: number;
  opacityScale?: number;
}) {
  return (
    <mesh
      geometry={SHARED_UNIT_PLANE_GEOM}
      position={[0, y, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      scale={[size, size, 1]}
      raycast={NOOP_RAYCAST}
      renderOrder={1}
    >
      <meshBasicMaterial
        color={theme.contactShadowColor}
        map={getContactShadowTexture() ?? undefined}
        transparent
        opacity={theme.contactShadowOpacity * opacityScale}
        depthWrite={false}
      />
    </mesh>
  );
}
